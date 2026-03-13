const AMBIENT_HEX = ["#eff1f4", "#adc2e5", "#7fa0ce", "#be5456", "#dd8b7f", "#f6f2ea"];

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function lerp(start, end, amount) {
  return start + (end - start) * amount;
}

function smoothstep(edge0, edge1, value) {
  const amount = clamp((value - edge0) / Math.max(edge1 - edge0, 0.0001));
  return amount * amount * (3 - 2 * amount);
}

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  const normalized = value.length === 3
    ? value.split("").map((char) => `${char}${char}`).join("")
    : value;

  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16)
  };
}

function mixColor(from, to, amount) {
  return {
    r: Math.round(lerp(from.r, to.r, amount)),
    g: Math.round(lerp(from.g, to.g, amount)),
    b: Math.round(lerp(from.b, to.b, amount))
  };
}

function rgbaString(color, alpha) {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
}

function compressPalette(palette, targetCount) {
  if (!palette?.length) {
    return [];
  }

  if (palette.length <= targetCount) {
    return palette;
  }

  return Array.from({ length: targetCount }, (_, index) => {
    const sampleIndex = Math.round((index / Math.max(targetCount - 1, 1)) * (palette.length - 1));
    return palette[sampleIndex];
  });
}

export class ParticleRenderer {
  constructor(canvas, config, stripeCache) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.config = config;
    this.stripeCache = stripeCache;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.ambientPalette = AMBIENT_HEX.map(hexToRgb);
    this.dots = [];

    this.resize();
    this.seedDots();
    window.addEventListener("resize", () => {
      this.resize();
      this.seedDots();
    });
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = rect.width || window.innerWidth;
    this.height = rect.height || window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  seedDots() {
    const columns = this.config.particles.grid_columns || 120;
    const rows = this.config.particles.grid_rows || 90;
    this.gridColumns = columns;
    this.gridRows = rows;
    const totalDots = columns * rows;
    const diagramTargets = this.buildShuffledIndices(totalDots);
    const bounds = this.getGridBounds();
    const spacingX = (bounds.maxX - bounds.minX) * this.width / Math.max(columns - 1, 1);
    const spacingY = (bounds.maxY - bounds.minY) * this.height / Math.max(rows - 1, 1);
    const maxRadius = Math.min(spacingX, spacingY) * 0.46;

    this.dots = [];
    let dotIndex = 0;
    for (let row = 0; row < rows; row += 1) {
      const rowT = rows === 1 ? 0.5 : row / (rows - 1);
      const yNorm = lerp(bounds.minY, bounds.maxY, rowT);

      for (let column = 0; column < columns; column += 1) {
        const columnT = columns === 1 ? 0.5 : column / (columns - 1);
        const xNorm = lerp(bounds.minX, bounds.maxX, columnT);
        const diagramIndex = diagramTargets[dotIndex];
        const diagramColumn = diagramIndex % columns;
        const diagramRow = Math.floor(diagramIndex / columns);
        const diagramColumnT = columns === 1 ? 0.5 : diagramColumn / (columns - 1);
        const diagramRowT = rows === 1 ? 0.5 : diagramRow / (rows - 1);
        const diagramXNorm = lerp(bounds.minX, bounds.maxX, diagramColumnT);
        const diagramYNorm = lerp(bounds.minY, bounds.maxY, diagramRowT);

        this.dots.push({
          column,
          row,
          columnT,
          rowT,
          xNorm,
          yNorm,
          diagramColumn,
          diagramRow,
          diagramXNorm,
          diagramYNorm,
          seed: Math.random(),
          driftBias: 0.72 + Math.random() * 1.08,
          sizeBias: 0.68 + Math.random() * 0.96,
          gapBias: Math.random(),
          diagramAnchorX: (Math.random() - 0.5) * 0.34,
          diagramAnchorY: (Math.random() - 0.5) * 0.42,
          maxRadius,
          offsetX: 0,
          offsetY: 0,
          velocityX: 0,
          velocityY: 0
        });

        dotIndex += 1;
      }
    }
  }

  render(now, deltaSeconds, tracking, snapshot, stripeAsset) {
    const time = now * 0.001;
    const paletteSource = stripeAsset?.palette?.length
      ? stripeAsset.palette
      : this.stripeCache.get("generic").palette;
    const palette = compressPalette(paletteSource, this.gridColumns || this.config.particles.grid_columns || 120);

    this.drawBackdrop(snapshot);
    this.ctx.save();
    this.ctx.globalCompositeOperation = "source-over";

    for (const dot of this.dots) {
      const portraitTone = this.sampleLivePortrait(tracking, dot.columnT, dot.rowT);
      const stripeColor = palette[Math.min(dot.diagramColumn, palette.length - 1)] || this.ambientPalette[0];
      this.updateDotMotion(dot, tracking, snapshot, portraitTone, time, deltaSeconds);
      const liveTone = this.computeLiveTone(snapshot, tracking, dot, portraitTone, time);
      const color = this.getDotColor(dot, portraitTone, liveTone, stripeColor);

      const diagramPresence = this.getDiagramPresence(dot);
      const sizeScale = lerp(0.78, 1.26, dot.sizeBias);
      const radius = dot.maxRadius *
        sizeScale *
        diagramPresence.radiusScale *
        lerp(0.26, 0.98, liveTone);
      const liveAlpha = lerp(0.34, 0.92, liveTone);
      const alpha = Math.max(liveAlpha, diagramPresence.alpha);

      const x = dot.xNorm * this.width + dot.offsetX;
      const y = dot.yNorm * this.height + dot.offsetY;

      this.ctx.fillStyle = rgbaString(color, alpha);
      this.ctx.beginPath();
      this.ctx.arc(x, y, Math.max(0.2, radius), 0, Math.PI * 2);
      this.ctx.fill();
    }

    this.ctx.restore();
  }

  drawBackdrop(snapshot) {
    this.ctx.clearRect(0, 0, this.width, this.height);
    const gradient = this.ctx.createLinearGradient(0, 0, this.width, this.height);
    gradient.addColorStop(0, "#05111a");
    gradient.addColorStop(0.4, "#071017");
    gradient.addColorStop(0.72, "#120b10");
    gradient.addColorStop(1, "#17080b");
    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const wash = this.ctx.createRadialGradient(
      this.width * 0.18,
      this.height * 0.25,
      0,
      this.width * 0.18,
      this.height * 0.25,
      this.width * 0.65
    );
    wash.addColorStop(0, "rgba(115, 159, 208, 0.12)");
    wash.addColorStop(1, "rgba(0, 0, 0, 0)");
    this.ctx.fillStyle = wash;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const warmWash = this.ctx.createRadialGradient(
      this.width * 0.82,
      this.height * 0.62,
      0,
      this.width * 0.82,
      this.height * 0.62,
      this.width * 0.58
    );
    warmWash.addColorStop(0, "rgba(183, 76, 83, 0.1)");
    warmWash.addColorStop(1, "rgba(0, 0, 0, 0)");
    this.ctx.fillStyle = warmWash;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const hazeAlpha = clamp(snapshot.diagramMix * 0.08, 0, 0.08);
    if (hazeAlpha > 0.001) {
      this.ctx.fillStyle = `rgba(255, 245, 236, ${hazeAlpha})`;
      this.ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  updateDotMotion(dot, tracking, snapshot, portraitTone, time, deltaSeconds) {
    const liveMotionStrength = this.config.particles.live_motion_strength ?? 1.3;
    const trackingMotionStrength = this.config.particles.tracking_motion_strength ?? 1.18;
    const backgroundMotionStrength = this.config.particles.background_motion_strength ?? 1.45;
    const coalesceStrength = this.config.particles.coalesce_strength ?? 1.3;
    const diagramMotionStrength = this.config.particles.diagram_motion_strength ?? 1.68;
    const diagramDissipateStrength = this.config.particles.diagram_dissipate_strength ?? 1.1;
    const diagramSettleStrength = this.config.particles.diagram_settle_strength ?? 0.34;
    const portraitInfluence = smoothstep(0.08, 0.92, portraitTone);
    const liveMix = clamp(1 - snapshot.diagramMix * 0.72, 0.34, 1);
    const diagramMotionMix = smoothstep(0.14, 1, snapshot.diagramMix);
    const diagramTargetOffsetX = (dot.diagramXNorm - dot.xNorm) * this.width * snapshot.diagramMix +
      dot.diagramAnchorX * dot.maxRadius * lerp(0.6, 1.15, diagramMotionMix);
    const diagramTargetOffsetY = (dot.diagramYNorm - dot.yNorm) * this.height * snapshot.diagramMix +
      dot.diagramAnchorY * dot.maxRadius * lerp(0.7, 1.25, diagramMotionMix);
    const maxOffsetX = Math.max(
      Math.abs(diagramTargetOffsetX) + dot.maxRadius * 8,
      dot.maxRadius * (4.2 + portraitInfluence * 2.6) * dot.driftBias
    );
    const maxOffsetY = Math.max(
      Math.abs(diagramTargetOffsetY) + dot.maxRadius * 8,
      dot.maxRadius * (4.2 + portraitInfluence * 2.6) * dot.driftBias
    );

    const baseX = dot.xNorm * this.width;
    const baseY = dot.yNorm * this.height;
    const trackerX = tracking.trackedX * this.width;
    const trackerY = tracking.trackedY * this.height;
    const dx = trackerX - baseX;
    const dy = trackerY - baseY;
    const distance = Math.hypot(dx, dy) || 1;
    const influenceRadius = Math.min(this.width, this.height) * 0.24;
    const falloff = tracking.presence
      ? Math.exp(-(distance * distance) / (influenceRadius * influenceRadius))
      : 0;
    const focusFalloff = tracking.presence
      ? Math.exp(-(distance * distance) / ((influenceRadius * 0.46) * (influenceRadius * 0.46)))
      : 0;
    const flow = (
      Math.sin(dot.columnT * 10.8 + time * 1.22 + dot.seed * 8.2) +
      Math.cos(dot.rowT * 8.9 - time * 0.94 + dot.seed * 6.4)
    ) * 0.5;
    const crossFlow = (
      Math.cos(dot.columnT * 7.4 - time * 0.82 + dot.seed * 10.3) +
      Math.sin(dot.rowT * 11.6 + time * 1.36 + dot.seed * 12.1)
    ) * 0.5;
    const backgroundDriftForce = dot.maxRadius *
      backgroundMotionStrength *
      dot.driftBias *
      (1.45 + (1 - portraitInfluence) * 1.4 + liveMix * 0.35);
    const liveDriftForce = dot.maxRadius *
      liveMotionStrength *
      liveMix *
      dot.driftBias *
      (0.7 + portraitInfluence * 0.64);
    const diagramDriftForce = dot.maxRadius *
      diagramMotionStrength *
      diagramMotionMix *
      (0.8 + dot.seed * 0.55);

    dot.velocityX += Math.cos(flow + dot.seed * 5.2) * backgroundDriftForce * deltaSeconds * 22;
    dot.velocityY += Math.sin(flow + dot.seed * 6.1) * backgroundDriftForce * deltaSeconds * 22;
    dot.velocityX += Math.cos(time * 3.3 + dot.seed * 11.7 + crossFlow) * liveDriftForce * deltaSeconds * 15;
    dot.velocityY += Math.sin(time * 2.9 + dot.seed * 10.3 - crossFlow) * liveDriftForce * deltaSeconds * 15;
    dot.velocityX += Math.sin(time * 1.85 + dot.rowT * 12.5 + dot.seed * 14.1) * diagramDriftForce * deltaSeconds * 11;
    dot.velocityY += Math.cos(time * 1.54 + dot.columnT * 10.7 + dot.seed * 13.2) * diagramDriftForce * deltaSeconds * 11;

    if (tracking.presence && !snapshot.freezeTracking) {
      const dragStrength = trackingMotionStrength * (0.5 + tracking.velocity * 1.6) * falloff;
      const coalesce = coalesceStrength * (0.45 + tracking.velocity * 1.8) * focusFalloff;
      dot.velocityX += (dx / distance) * dot.maxRadius * dragStrength * deltaSeconds * 28;
      dot.velocityY += (dy / distance) * dot.maxRadius * dragStrength * deltaSeconds * 28;
      dot.velocityX += (dx / distance) * dot.maxRadius * coalesce * deltaSeconds * 54;
      dot.velocityY += (dy / distance) * dot.maxRadius * coalesce * deltaSeconds * 54;
      dot.velocityX += Math.cos(time * 2.4 + dot.seed * 9.4) * falloff * dot.maxRadius * deltaSeconds * 20;
      dot.velocityY += Math.sin(time * 2.05 + dot.seed * 8.8) * falloff * dot.maxRadius * deltaSeconds * 20;
    }

    const dissipateMix = snapshot.freezeTracking
      ? 0.52 + diagramMotionMix * 0.68
      : diagramMotionMix * 0.22;
    dot.velocityX -= (dx / distance) * dot.maxRadius * diagramDissipateStrength * dissipateMix * deltaSeconds * 10;
    dot.velocityY -= (dy / distance) * dot.maxRadius * diagramDissipateStrength * dissipateMix * deltaSeconds * 10;

    const settleMix = smoothstep(0.04, 0.82, snapshot.revealMix);
    dot.velocityX += (diagramTargetOffsetX - dot.offsetX) * diagramSettleStrength * settleMix * deltaSeconds * 12;
    dot.velocityY += (diagramTargetOffsetY - dot.offsetY) * diagramSettleStrength * settleMix * deltaSeconds * 12;

    const damping = 0.88 + snapshot.diagramMix * 0.05;
    dot.velocityX *= Math.pow(damping, deltaSeconds * 60);
    dot.velocityY *= Math.pow(damping, deltaSeconds * 60);
    dot.offsetX = clamp(dot.offsetX + dot.velocityX * deltaSeconds, -maxOffsetX, maxOffsetX);
    dot.offsetY = clamp(dot.offsetY + dot.velocityY * deltaSeconds, -maxOffsetY, maxOffsetY);
  }

  getDiagramPresence(dot) {
    const radiusScale = lerp(0.82, 1.04, dot.gapBias);

    return {
      alpha: lerp(0.74, 0.88, dot.sizeBias),
      radiusScale
    };
  }

  buildShuffledIndices(total) {
    const indices = Array.from({ length: total }, (_, index) => index);

    for (let index = indices.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      const nextValue = indices[index];
      indices[index] = indices[swapIndex];
      indices[swapIndex] = nextValue;
    }

    return indices;
  }

  getGridBounds() {
    return {
      minX: 0.03,
      minY: 0.04,
      maxX: 0.97,
      maxY: 0.96
    };
  }

  computeLiveTone(snapshot, tracking, dot, portraitTone, time) {
    if (tracking.presence) {
      const boostedPortrait = smoothstep(0.1, 0.95, portraitTone);
      return clamp(lerp(0.02, 1, boostedPortrait), 0, 1);
    }

    const ambientFloor = this.config.particles.ambient_floor ?? 0.08;
    const shimmer = (
      Math.sin(dot.columnT * 11 + time * 0.22 + dot.seed * 6.1) +
      Math.cos(dot.rowT * 9 - time * 0.18 + dot.seed * 4.2)
    ) * 0.5;
    const ambientTone = ambientFloor + (shimmer * 0.5 + 0.5) * 0.16;

    return clamp(ambientTone * (1 - snapshot.diagramMix), 0.02, 0.28);
  }

  getDotColor(dot, portraitTone, liveTone, stripeColor) {
    const white = { r: 248, g: 244, b: 234 };
    const deep = { r: 5, g: 8, b: 14 };
    const liveColorStrength = this.config.particles.live_color_strength ?? 1.28;
    const highlightMix = smoothstep(0.16, 0.96, portraitTone);
    const bodyMix = clamp(0.28 + liveTone * (0.78 + liveColorStrength * 0.12), 0, 1);
    const shaded = mixColor(deep, stripeColor, bodyMix);
    return mixColor(shaded, white, highlightMix * 0.16 * liveColorStrength);
  }

  sampleLivePortrait(tracking, xNorm, yNorm) {
    const portraitValue = this.sampleCameraPortrait(tracking.portrait, xNorm, yNorm);
    const silhouetteValue = this.sampleCameraSilhouette(tracking.silhouette, xNorm, yNorm);

    if (tracking.portrait?.available) {
      const contrasted = smoothstep(0.08, 0.94, portraitValue);
      const masked = tracking.silhouette?.available
        ? clamp(contrasted * 0.82 + silhouetteValue * 0.18, 0, 1)
        : contrasted;
      return masked;
    }

    if (tracking.silhouette?.available) {
      return silhouetteValue;
    }

    if (!tracking.presence) {
      return 0;
    }

    return this.sampleProceduralPortrait(tracking, xNorm, yNorm);
  }

  sampleCameraPortrait(portrait, xNorm, yNorm) {
    if (!portrait?.available || !portrait.data?.length) {
      return 0;
    }

    const width = portrait.width;
    const height = portrait.height;
    const mirroredX = portrait.mirrored ? 1 - xNorm : xNorm;
    const sampleX = clamp(mirroredX * (width - 1), 0, width - 1);
    const sampleY = clamp(yNorm * (height - 1), 0, height - 1);
    const baseX = Math.floor(sampleX);
    const baseY = Math.floor(sampleY);

    let total = 0;
    let weightTotal = 0;

    for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        const ix = clamp(baseX + offsetX, 0, width - 1);
        const iy = clamp(baseY + offsetY, 0, height - 1);
        const weight = offsetX === 0 && offsetY === 0 ? 0.45 : 0.06875;
        total += portrait.data[iy * width + ix] * weight;
        weightTotal += weight;
      }
    }

    return clamp(total / Math.max(weightTotal, 0.0001), 0, 1);
  }

  sampleCameraSilhouette(silhouette, xNorm, yNorm) {
    if (!silhouette?.available || !silhouette.data?.length) {
      return 0;
    }

    const width = silhouette.width;
    const height = silhouette.height;
    const mirroredX = silhouette.mirrored ? 1 - xNorm : xNorm;
    const sampleX = clamp(mirroredX * (width - 1), 0, width - 1);
    const sampleY = clamp(yNorm * (height - 1), 0, height - 1);
    const baseX = Math.floor(sampleX);
    const baseY = Math.floor(sampleY);

    let total = 0;
    let weightTotal = 0;

    for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        const ix = clamp(baseX + offsetX, 0, width - 1);
        const iy = clamp(baseY + offsetY, 0, height - 1);
        const weight = offsetX === 0 && offsetY === 0 ? 0.4 : 0.075;
        total += silhouette.data[iy * width + ix] * weight;
        weightTotal += weight;
      }
    }

    return clamp(total / Math.max(weightTotal, 0.0001), 0, 1);
  }

  sampleProceduralPortrait(tracking, xNorm, yNorm) {
    const centerX = tracking.trackedX;
    const centerY = tracking.trackedY + 0.015;
    const height = lerp(0.46, 0.74, tracking.distanceEstimate);
    const width = height * 0.42;
    const localX = (xNorm - centerX) / Math.max(width * 0.5, 0.0001);
    const localY = (yNorm - centerY) / Math.max(height * 0.58, 0.0001);

    const head = 1 - smoothstep(0.7, 1.02, Math.hypot(localX / 0.58, (localY + 0.64) / 0.4));
    const torsoBand = clamp((localY + 0.18) / 1.2, 0, 1);
    const torsoHalfWidth = lerp(0.3, 0.8, torsoBand) * (1 - smoothstep(0.82, 1.14, localY));
    const torso = localY > -0.2 && localY < 1.06
      ? 1 - smoothstep(torsoHalfWidth, torsoHalfWidth + 0.14, Math.abs(localX))
      : 0;

    return clamp(Math.max(head, torso * 0.92), 0, 1);
  }
}

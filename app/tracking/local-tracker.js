function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function formatCameraError(error) {
  if (!error || !error.name) {
    return "Camera access failed. Pointer fallback is still available.";
  }

  switch (error.name) {
    case "NotAllowedError":
      return "Camera permission was denied. Pointer fallback is still available.";
    case "NotFoundError":
      return "No camera was found on this machine. Pointer fallback is still available.";
    case "NotReadableError":
      return "Camera is busy in another app. Close that app or keep using pointer fallback.";
    default:
      return `${error.name}: camera startup failed. Pointer fallback is still available.`;
  }
}

export class LocalTracker {
  constructor(element, config, previewCanvas) {
    this.element = element;
    this.config = config;
    this.previewCanvas = previewCanvas;
    this.previewContext = previewCanvas?.getContext("2d", { willReadFrequently: true }) || null;
    this.timeoutMs = config.tracking.presence_timeout_ms;
    this.cameraConfig = config.tracking.camera;
    this.cameraSupported = Boolean(navigator.mediaDevices?.getUserMedia);

    this.pointerTrackingEnabled = true;
    this.manualPresence = false;
    this.distanceOverride = 0.58;
    this.presence = false;
    this.presenceStartedAt = 0;
    this.source = "idle";

    this.pointerX = 0.5;
    this.pointerY = 0.52;
    this.pointerLastSeenAt = 0;

    this.cameraEnabled = false;
    this.cameraState = this.cameraSupported ? "idle" : "unsupported";
    this.cameraStatus = this.cameraSupported
      ? "Camera ready. Auto-start will be attempted; pointer fallback stays available."
      : "Camera tracking is unsupported here. Pointer fallback stays available.";
    this.cameraLastSeenAt = 0;
    this.cameraTargetX = 0.5;
    this.cameraTargetY = 0.52;
    this.cameraDistanceEstimate = 0.58;
    this.cameraConfidence = 0;
    this.lastCameraSampleAt = 0;
    this.sampleIntervalMs = this.cameraConfig.sample_interval_ms;
    this.frozen = false;
    this.frozenAt = 0;
    this.frozenPresenceDurationMs = 0;
    this.frozenTracking = null;

    this.trackedX = 0.5;
    this.trackedY = 0.52;
    this.velocity = 0;

    this.video = document.createElement("video");
    this.video.autoplay = true;
    this.video.muted = true;
    this.video.playsInline = true;

    this.processingCanvas = document.createElement("canvas");
    this.processingCanvas.width = this.cameraConfig.sample_width;
    this.processingCanvas.height = this.cameraConfig.sample_height;
    this.processingContext = this.processingCanvas.getContext("2d", { willReadFrequently: true });
    this.backgroundFrame = null;
    this.silhouetteField = null;
    this.portraitField = null;
    this.silhouetteBounds = null;
    this.silhouetteStrength = 0;

    element.addEventListener("pointermove", (event) => this.handlePointerMove(event));
    element.addEventListener("pointerdown", (event) => this.handlePointerMove(event));
    this.drawPreview();
  }

  async initialize() {
    if (!this.cameraConfig.auto_start) {
      this.drawPreview();
      return false;
    }

    return this.enableCamera();
  }

  async toggleCamera() {
    if (this.cameraEnabled) {
      this.disableCamera();
      return false;
    }

    return this.enableCamera();
  }

  async enableCamera() {
    if (!this.cameraSupported) {
      this.cameraState = "unsupported";
      this.cameraStatus = "Camera tracking is unsupported here. Pointer fallback stays available.";
      return false;
    }

    if (this.cameraEnabled) {
      return true;
    }

    this.cameraState = "starting";
    this.cameraStatus = "Requesting camera access...";

    try {
      const constraints = {
        audio: false,
        video: {
          width: { ideal: this.cameraConfig.ideal_width },
          height: { ideal: this.cameraConfig.ideal_height },
          facingMode: { ideal: this.cameraConfig.facing_mode }
        }
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.video.srcObject = this.stream;
      this.resetSilhouetteState();
      await this.video.play();

      this.cameraEnabled = true;
      this.cameraState = "live";
      this.cameraStatus = "Camera live. Motion-based centroid tracking is active.";
      return true;
    } catch (error) {
      this.cameraEnabled = false;
      this.cameraState = "error";
      this.cameraStatus = formatCameraError(error);
      return false;
    }
  }

  disableCamera() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
    }

    this.stream = null;
    this.video.srcObject = null;
    this.cameraEnabled = false;
    this.cameraState = this.cameraSupported ? "idle" : "unsupported";
    this.cameraConfidence = 0;
    this.resetSilhouetteState();
    this.cameraStatus = this.cameraSupported
      ? "Camera paused. Pointer fallback is active."
      : "Camera tracking is unsupported here. Pointer fallback stays available.";
    this.drawPreview();
  }

  resetSilhouetteState() {
    const totalPixels = this.processingCanvas.width * this.processingCanvas.height;
    this.backgroundFrame = null;
    this.silhouetteField = new Float32Array(totalPixels);
    this.portraitField = new Float32Array(totalPixels);
    this.silhouetteBounds = null;
    this.silhouetteStrength = 0;
  }

  setManualPresence(enabled) {
    this.manualPresence = enabled;
    if (enabled) {
      this.pointerLastSeenAt = performance.now();
    }
  }

  setUsePointer(enabled) {
    this.pointerTrackingEnabled = enabled;
  }

  setDistance(value) {
    this.distanceOverride = clamp(Number(value), 0.2, 1);
  }

  setFrozen(enabled, trackingSnapshot = null) {
    if (enabled === this.frozen) {
      return;
    }

    if (enabled) {
      const snapshot = trackingSnapshot || this.createTrackingSnapshot();
      this.frozen = true;
      this.frozenAt = performance.now();
      this.frozenPresenceDurationMs = snapshot.presenceDurationMs || 0;
      this.frozenTracking = {
        ...snapshot,
        source: "locked",
        frozen: true,
        cameraStatus: "Tracking frozen while the full-screen diagram completes."
      };
      return;
    }

    this.frozen = false;
    this.frozenTracking = null;
    this.frozenAt = 0;
    this.frozenPresenceDurationMs = 0;

    if (this.cameraEnabled) {
      this.cameraStatus = "Camera live. Tracking resumed after the diagram hold.";
    } else {
      this.cameraStatus = "Pointer fallback active. Tracking resumed after the diagram hold.";
    }
  }

  handlePointerMove(event) {
    if (!this.pointerTrackingEnabled) {
      return;
    }

    const rect = this.element.getBoundingClientRect();
    this.pointerX = clamp((event.clientX - rect.left) / Math.max(rect.width, 1));
    this.pointerY = clamp((event.clientY - rect.top) / Math.max(rect.height, 1));
    this.pointerLastSeenAt = performance.now();
  }

  update(now, deltaSeconds) {
    if (this.frozen && this.frozenTracking) {
      return {
        ...this.frozenTracking,
        presenceDurationMs: this.frozenPresenceDurationMs + (now - this.frozenAt),
        frozen: true
      };
    }

    this.sampleCamera(now);

    const cameraPresence = this.cameraEnabled && now - this.cameraLastSeenAt < this.timeoutMs;
    const pointerPresence = this.pointerTrackingEnabled && now - this.pointerLastSeenAt < this.timeoutMs;
    const nextPresence = this.manualPresence || cameraPresence || pointerPresence;

    let targetX = this.trackedX;
    let targetY = this.trackedY;
    let distanceEstimate = this.distanceOverride;
    let confidence = 0;
    let source = "idle";

    if (cameraPresence) {
      targetX = this.cameraTargetX;
      targetY = this.cameraTargetY;
      distanceEstimate = this.cameraDistanceEstimate;
      confidence = this.cameraConfidence;
      source = "camera";
    } else if (pointerPresence) {
      targetX = this.pointerX;
      targetY = this.pointerY;
      confidence = 0.92;
      source = "pointer";
    } else if (this.manualPresence) {
      confidence = 0.45;
      source = "manual";
    }

    if (nextPresence && !this.presence) {
      this.presenceStartedAt = now;
    } else if (!nextPresence && this.presence) {
      this.presenceStartedAt = 0;
    }

    this.presence = nextPresence;
    this.source = source;

    const previousX = this.trackedX;
    const previousY = this.trackedY;
    const smoothingBase = source === "camera" ? 1.9 : 1.4;
    const smoothing = 1 - Math.pow(0.001, deltaSeconds * smoothingBase);

    this.trackedX += (targetX - this.trackedX) * smoothing;
    this.trackedY += (targetY - this.trackedY) * smoothing;

    const dx = this.trackedX - previousX;
    const dy = this.trackedY - previousY;
    const nextVelocity = Math.hypot(dx, dy) / Math.max(deltaSeconds, 0.001);
    this.velocity = this.velocity * 0.76 + nextVelocity * 0.24;

    if (!this.presence) {
      this.velocity *= 0.88;
    }

    return this.createTrackingSnapshot({
      presence: this.presence,
      trackedX: this.trackedX,
      trackedY: this.trackedY,
      distanceEstimate,
      velocity: this.velocity,
      confidence,
      presenceDurationMs: this.presenceStartedAt ? now - this.presenceStartedAt : 0,
      source,
      cameraState: this.cameraState,
      cameraStatus: this.cameraStatus,
      cameraEnabled: this.cameraEnabled,
      frozen: false
    });
  }

  createTrackingSnapshot(overrides = {}) {
    return {
      presence: this.presence,
      trackedX: this.trackedX,
      trackedY: this.trackedY,
      distanceEstimate: this.distanceOverride,
      velocity: this.velocity,
      confidence: this.cameraConfidence,
      presenceDurationMs: this.presenceStartedAt ? performance.now() - this.presenceStartedAt : 0,
      source: this.source,
      cameraState: this.cameraState,
      cameraStatus: this.cameraStatus,
      cameraEnabled: this.cameraEnabled,
      silhouette: {
        available: Boolean(this.silhouetteBounds && this.silhouetteStrength > this.cameraConfig.silhouette_threshold),
        source: this.cameraEnabled ? "camera" : "procedural",
        width: this.processingCanvas.width,
        height: this.processingCanvas.height,
        data: this.silhouetteField,
        bounds: this.silhouetteBounds,
        strength: this.silhouetteStrength,
        mirrored: this.cameraConfig.mirror_x
      },
      portrait: {
        available: Boolean(this.cameraEnabled && this.portraitField?.length),
        width: this.processingCanvas.width,
        height: this.processingCanvas.height,
        data: this.portraitField,
        mirrored: this.cameraConfig.mirror_x
      },
      frozen: this.frozen,
      ...overrides
    };
  }

  sampleCamera(now) {
    if (!this.cameraEnabled || !this.processingContext) {
      return;
    }

    if (now - this.lastCameraSampleAt < this.sampleIntervalMs) {
      return;
    }

    if (this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return;
    }

    this.lastCameraSampleAt = now;

    const width = this.processingCanvas.width;
    const height = this.processingCanvas.height;
    const totalPixels = width * height;
    const minActivePixels = Math.max(12, Math.floor(totalPixels * this.cameraConfig.min_active_ratio));
    const minSilhouettePixels = Math.max(18, Math.floor(totalPixels * this.cameraConfig.min_silhouette_ratio));
    const threshold = this.cameraConfig.difference_threshold;
    const silhouetteThreshold = this.cameraConfig.silhouette_threshold;

    this.processingContext.drawImage(this.video, 0, 0, width, height);
    const frame = this.processingContext.getImageData(0, 0, width, height);
    const { data } = frame;

    if (!this.backgroundFrame || this.backgroundFrame.length !== totalPixels) {
      this.backgroundFrame = new Float32Array(totalPixels);
      this.silhouetteField = new Float32Array(totalPixels);
      this.portraitField = new Float32Array(totalPixels);
      for (let index = 0; index < totalPixels; index += 1) {
        const offset = index * 4;
        const luma = data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722;
        this.backgroundFrame[index] = luma;
        this.portraitField[index] = clamp(Math.pow(luma / 255, 0.9), 0, 1);
      }
      this.drawPreview();
      return;
    }

    let activePixels = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let weightedX = 0;
    let weightedY = 0;
    let totalWeight = 0;
    let silhouettePixels = 0;
    let silhouetteWeightTotal = 0;
    let silhouetteMinX = width;
    let silhouetteMinY = height;
    let silhouetteMaxX = 0;
    let silhouetteMaxY = 0;
    const previewMask = this.previewContext ? new Uint8ClampedArray(totalPixels) : null;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const offset = index * 4;
        const luma = data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722;
        const background = this.backgroundFrame[index];
        const diff = Math.abs(luma - background);
        const active = diff > threshold;
        const motionValue = clamp((diff - threshold) / Math.max(1, 255 - threshold), 0, 1);
        const normalizedLuma = clamp(Math.pow(luma / 255, 0.9), 0, 1);

        if (this.portraitField) {
          this.portraitField[index] = normalizedLuma;
        }

        if (active) {
          const weight = diff;
          activePixels += 1;
          weightedX += x * weight;
          weightedY += y * weight;
          totalWeight += weight;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
          this.backgroundFrame[index] = background * this.cameraConfig.foreground_keep +
            luma * (1 - this.cameraConfig.foreground_keep);
        } else {
          this.backgroundFrame[index] = background * this.cameraConfig.background_keep +
            luma * (1 - this.cameraConfig.background_keep);
        }

        const previousSilhouette = this.silhouetteField[index] || 0;
        const nextSilhouette = Math.max(
          previousSilhouette * this.cameraConfig.silhouette_decay,
          motionValue * this.cameraConfig.motion_gain
        );
        this.silhouetteField[index] = clamp(nextSilhouette, 0, 1);

        if (this.silhouetteField[index] >= silhouetteThreshold) {
          silhouettePixels += 1;
          silhouetteWeightTotal += this.silhouetteField[index];
          silhouetteMinX = Math.min(silhouetteMinX, x);
          silhouetteMinY = Math.min(silhouetteMinY, y);
          silhouetteMaxX = Math.max(silhouetteMaxX, x);
          silhouetteMaxY = Math.max(silhouetteMaxY, y);
        }

        if (previewMask) {
          previewMask[index] = Math.round(this.silhouetteField[index] * 255);
        }
      }
    }

    const currentSilhouetteStrength = silhouetteWeightTotal / Math.max(silhouettePixels, 1);

    if (activePixels >= minActivePixels && totalWeight > 0) {
      const normalizedX = weightedX / totalWeight / Math.max(width - 1, 1);
      const normalizedY = weightedY / totalWeight / Math.max(height - 1, 1);
      const boxWidth = maxX - minX + 1;
      const boxHeight = maxY - minY + 1;
      const areaRatio = (boxWidth * boxHeight) / totalPixels;

      this.cameraTargetX = this.cameraConfig.mirror_x ? 1 - normalizedX : normalizedX;
      this.cameraTargetY = normalizedY;
      this.cameraDistanceEstimate = clamp(Math.sqrt(areaRatio) * 2.4, 0.2, 1);
      this.cameraConfidence = clamp((activePixels / totalPixels) / this.cameraConfig.min_active_ratio, 0, 1);
      this.cameraLastSeenAt = now;
      this.cameraStatus = "Camera live. Tracking movement and accumulating a silhouette.";
    } else if (silhouettePixels >= minSilhouettePixels && currentSilhouetteStrength > silhouetteThreshold) {
      this.cameraLastSeenAt = now;
      this.cameraConfidence = Math.max(this.cameraConfidence * 0.96, currentSilhouetteStrength * 0.9);
      this.cameraStatus = "Camera live. Holding a silhouette-shaped figure for the reveal.";
    } else {
      this.cameraConfidence *= 0.85;
      this.cameraStatus = "Camera live. Awaiting movement to establish a silhouette.";
    }

    if (silhouettePixels >= minSilhouettePixels) {
      const rawMinX = silhouetteMinX / width;
      const rawMaxX = (silhouetteMaxX + 1) / width;
      this.silhouetteBounds = {
        minX: this.cameraConfig.mirror_x ? 1 - rawMaxX : rawMinX,
        minY: silhouetteMinY / height,
        maxX: this.cameraConfig.mirror_x ? 1 - rawMinX : rawMaxX,
        maxY: (silhouetteMaxY + 1) / height
      };
      this.silhouetteStrength = currentSilhouetteStrength;
    } else {
      this.silhouetteBounds = null;
      this.silhouetteStrength *= 0.92;
    }

    this.drawPreview(previewMask, {
      activePixels,
      minActivePixels,
      minX,
      minY,
      maxX,
      maxY,
      silhouettePixels,
      minSilhouettePixels,
      silhouetteMinX,
      silhouetteMinY,
      silhouetteMaxX,
      silhouetteMaxY
    });
  }

  drawPreview(previewMask = null, bounds = null) {
    if (!this.previewContext || !this.previewCanvas) {
      return;
    }

    const width = this.previewCanvas.width;
    const height = this.previewCanvas.height;

    this.previewContext.clearRect(0, 0, width, height);
    this.previewContext.fillStyle = "#08121a";
    this.previewContext.fillRect(0, 0, width, height);

    if (previewMask) {
      const image = this.previewContext.createImageData(width, height);

      for (let index = 0; index < previewMask.length; index += 1) {
        const value = previewMask[index];
        const portrait = this.portraitField?.[index] ?? 0;
        const gray = Math.round(portrait * 255);
        const offset = index * 4;
        image.data[offset] = Math.round(gray * 0.82 + value * 0.18);
        image.data[offset + 1] = Math.round(gray * 0.82 + value * 0.08);
        image.data[offset + 2] = Math.round(gray * 0.9 + value * 0.12);
        image.data[offset + 3] = 230;
      }

      this.previewContext.putImageData(image, 0, 0);
    }

    this.previewContext.strokeStyle = "rgba(143, 180, 223, 0.28)";
    this.previewContext.strokeRect(0.5, 0.5, width - 1, height - 1);

    if (bounds && bounds.silhouettePixels >= bounds.minSilhouettePixels) {
      this.previewContext.strokeStyle = "rgba(255, 242, 226, 0.9)";
      this.previewContext.lineWidth = 1.5;
      this.previewContext.strokeRect(
        bounds.silhouetteMinX + 0.5,
        bounds.silhouetteMinY + 0.5,
        Math.max(1, bounds.silhouetteMaxX - bounds.silhouetteMinX),
        Math.max(1, bounds.silhouetteMaxY - bounds.silhouetteMinY)
      );

      const centroidX = this.cameraConfig.mirror_x
        ? (1 - this.cameraTargetX) * width
        : this.cameraTargetX * width;
      const centroidY = this.cameraTargetY * height;

      this.previewContext.fillStyle = "#f6f2ea";
      this.previewContext.beginPath();
      this.previewContext.arc(centroidX, centroidY, 4, 0, Math.PI * 2);
      this.previewContext.fill();
    }
  }
}

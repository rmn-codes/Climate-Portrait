const STATES = {
  IDLE: "IDLE",
  PRESENCE: "PRESENCE",
  IDENTITY_PENDING: "IDENTITY_PENDING",
  REVEAL: "REVEAL",
  DISPLAY: "DISPLAY",
  RESET: "RESET"
};

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0, edge1, value) {
  const amount = clamp((value - edge0) / Math.max(edge1 - edge0, 0.0001));
  return amount * amount * (3 - 2 * amount);
}

export class InteractionStateMachine {
  constructor(config, participants) {
    this.config = config;
    this.participantMap = new Map(participants.map((profile) => [profile.person_id, profile]));
    this.state = STATES.IDLE;
    this.stateStartedAt = performance.now();
    this.selectedPersonId = null;
    this.selectedIdentity = null;
    this.activePersonId = null;
    this.activeIdentity = null;
    this.awaitingSceneClear = false;
  }

  selectProfile(personId, identity = {}) {
    if (!personId || !this.participantMap.has(personId)) {
      return;
    }

    const profile = this.participantMap.get(personId);
    if (!profile.consent_enabled) {
      return;
    }

    this.awaitingSceneClear = false;
    this.selectedPersonId = personId;
    this.selectedIdentity = {
      personId,
      source: identity.source || "manual_fallback",
      consentId: identity.consentId || null,
      entryCode: identity.entryCode || null,
      verificationMode: identity.verificationMode || null,
      verified: Boolean(identity.verified),
      claimedAt: identity.claimedAt || new Date().toISOString()
    };
  }

  clearSelection() {
    this.selectedPersonId = null;
    this.selectedIdentity = null;
  }

  forceReset() {
    if (this.state === STATES.IDLE) {
      this.selectedPersonId = null;
      this.selectedIdentity = null;
      this.activePersonId = null;
      this.activeIdentity = null;
      return;
    }

    this.transition(STATES.RESET, performance.now());
  }

  update(now, tracking) {
    const elapsed = now - this.stateStartedAt;
    const timing = this.config.timing;

    switch (this.state) {
      case STATES.IDLE:
        this.activePersonId = null;
        this.activeIdentity = null;
        if (this.awaitingSceneClear) {
          if (!tracking.presence) {
            this.awaitingSceneClear = false;
          }
        } else if (tracking.presenceDurationMs >= timing.presence_debounce_ms) {
          this.transition(STATES.PRESENCE, now);
        }
        break;

      case STATES.PRESENCE:
        if (!tracking.presence) {
          this.transition(STATES.IDLE, now);
        } else if (tracking.presenceDurationMs >= timing.identity_prompt_delay_ms) {
          this.transition(STATES.IDENTITY_PENDING, now);
        }
        break;

      case STATES.IDENTITY_PENDING:
        if (!tracking.presence) {
          this.transition(STATES.IDLE, now);
        } else if (this.selectedProfile) {
          this.activePersonId = this.selectedPersonId;
          this.activeIdentity = this.selectedIdentity;
          this.transition(STATES.REVEAL, now);
        }
        break;

      case STATES.REVEAL:
        if (!tracking.presence && elapsed >= timing.reveal_duration_ms * 0.3) {
          this.transition(STATES.RESET, now);
        } else if (elapsed >= timing.reveal_duration_ms) {
          this.transition(STATES.DISPLAY, now);
        }
        break;

      case STATES.DISPLAY:
        if (!tracking.presence || elapsed >= timing.display_hold_ms) {
          this.transition(STATES.RESET, now);
        }
        break;

      case STATES.RESET:
        if (elapsed >= timing.reset_duration_ms) {
          this.selectedPersonId = null;
          this.selectedIdentity = null;
          this.activePersonId = null;
          this.activeIdentity = null;
          this.awaitingSceneClear = true;
          this.transition(STATES.IDLE, now);
        }
        break;

      default:
        break;
    }

    return this.snapshot(now, tracking);
  }

  transition(nextState, now) {
    if (this.state === nextState) {
      return;
    }

    this.state = nextState;
    this.stateStartedAt = now;
  }

  snapshot(now, tracking) {
    const elapsed = now - this.stateStartedAt;
    const revealDuration = this.config.timing.reveal_duration_ms;
    const resetDuration = this.config.timing.reset_duration_ms;
    const stillness = 1 - clamp(tracking.velocity * 3.4, 0, 1);
    const revealProgress = clamp(elapsed / Math.max(revealDuration, 1));
    const resetProgress = clamp(elapsed / Math.max(resetDuration, 1));
    const revealMix = this.state === STATES.REVEAL
      ? revealProgress
      : this.state === STATES.DISPLAY
        ? 1
        : this.state === STATES.RESET
          ? 1 - resetProgress
          : 0;
    const screenFillMix = this.state === STATES.REVEAL
      ? smoothstep(0.02, 0.42, revealProgress)
      : this.state === STATES.DISPLAY
        ? 1
        : this.state === STATES.RESET
          ? 1 - smoothstep(0, 0.45, resetProgress)
          : 0;
    const diagramMix = this.state === STATES.REVEAL
      ? smoothstep(0.26, 1, revealProgress)
      : this.state === STATES.DISPLAY
        ? 1
        : this.state === STATES.RESET
          ? 1 - smoothstep(0, 1, resetProgress)
          : 0;

    const orderBoost = this.state === STATES.IDENTITY_PENDING
      ? 0.14 * stillness
      : this.state === STATES.PRESENCE
        ? 0.06
        : 0;

    return {
      state: this.state,
      selectedProfile: this.selectedProfile,
      activeProfile: this.activeProfile,
      selectedIdentity: this.selectedIdentity,
      activeIdentity: this.activeIdentity,
      revealMix,
      screenFillMix,
      diagramMix,
      freezeTracking: this.state === STATES.REVEAL || this.state === STATES.DISPLAY,
      identitySource: this.activeIdentity?.source || this.selectedIdentity?.source || "none",
      orderFactor: clamp(
        revealMix * (0.68 + stillness * this.config.particles.stillness_order_gain) + orderBoost,
        0,
        1
      ),
      elapsedMs: elapsed,
      stillness,
      awaitingSceneClear: this.awaitingSceneClear
    };
  }

  get selectedProfile() {
    return this.selectedPersonId ? this.participantMap.get(this.selectedPersonId) || null : null;
  }

  get activeProfile() {
    return this.activePersonId ? this.participantMap.get(this.activePersonId) || null : null;
  }
}

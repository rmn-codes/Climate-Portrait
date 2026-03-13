const STATE_COPY = {
  IDLE: {
    chip: "IDLE",
    runtime: "Field resting in ambient mode.",
    kicker: "Ambient field",
    title: "Awaiting presence",
    body: "Move the pointer through the canvas to stand in for the tracking service."
  },
  PRESENCE: {
    chip: "PRESENCE",
    runtime: "Presence detected. The field is beginning to listen.",
    kicker: "Presence detected",
    title: "Field is listening",
    body: "Motion is influencing the particle field. Stay long enough to prompt identity selection."
  },
  IDENTITY_PENDING: {
    chip: "IDENTITY",
    runtime: "Identity prompt unlocked. Event claim or fallback selection can bind the reveal.",
    kicker: "Consent moment",
    title: "Awaiting a verified guest",
    body: "Use an event claim code for the QR flow, or use the operator roster as fallback."
  },
  REVEAL: {
    chip: "REVEAL",
    runtime: "Particles are resolving into vertical climate stripes.",
    kicker: "Reveal in motion",
    title: "Resolving stripes",
    body: "Motion still affects the field, but stillness increases order and clarity."
  },
  DISPLAY: {
    chip: "DISPLAY",
    runtime: "Reveal complete. Holding the resolved composition.",
    kicker: "Climate composition",
    title: "Stripes in view",
    body: "The selected location holds long enough for contemplation before reset."
  },
  RESET: {
    chip: "RESET",
    runtime: "Dissolving back into ambient abstraction.",
    kicker: "Resetting",
    title: "Returning to field",
    body: "The system is easing back to idle without a hard cut."
  }
};

export class ControlPanel {
  constructor({
    participants,
    onSelectProfile,
    onClaimEntryCode,
    onClearSelection,
    onForceReset,
    onToggleCamera,
    onPresenceLockChange,
    onPointerTrackingChange,
    onDistanceChange
  }) {
    this.participants = participants;
    this.filteredParticipants = participants;
    this.onSelectProfile = onSelectProfile;
    this.onClaimEntryCode = onClaimEntryCode;
    this.lastSelectedId = null;

    this.elements = {
      claimCode: document.getElementById("event-claim-code"),
      claimCodeButton: document.getElementById("claim-entry-code"),
      search: document.getElementById("participant-search"),
      list: document.getElementById("participant-list"),
      clearSelection: document.getElementById("clear-selection"),
      forceReset: document.getElementById("force-reset"),
      toggleCamera: document.getElementById("toggle-camera"),
      presenceLock: document.getElementById("presence-lock"),
      pointerTracking: document.getElementById("pointer-tracking"),
      distanceRange: document.getElementById("distance-range"),
      trackerStatus: document.querySelector("[data-tracker-status]"),
      stateChip: document.querySelector("[data-state-chip]"),
      runtimeCopy: document.querySelector("[data-runtime-copy]"),
      systemMessage: document.querySelector("[data-system-message]"),
      sceneKicker: document.querySelector("[data-scene-kicker]"),
      sceneTitle: document.querySelector("[data-scene-title]"),
      sceneBody: document.querySelector("[data-scene-body]"),
      metricSource: document.querySelector("[data-metric-source]"),
      metricPresence: document.querySelector("[data-metric-presence]"),
      metricVelocity: document.querySelector("[data-metric-velocity]"),
      metricDwell: document.querySelector("[data-metric-dwell]"),
      metricSelected: document.querySelector("[data-metric-selected]"),
      metricIdentitySource: document.querySelector("[data-metric-identity-source]"),
      metricConfidence: document.querySelector("[data-metric-confidence]")
    };

    this.elements.search.addEventListener("input", () => {
      const query = this.elements.search.value.trim().toLowerCase();
      this.filteredParticipants = this.participants.filter((profile) => {
        return (
          profile.display_name.toLowerCase().includes(query) ||
          profile.place_label.toLowerCase().includes(query)
        );
      });
      this.renderParticipantList();
      this.syncSelectedState(this.lastSelectedId);
    });

    this.elements.claimCodeButton.addEventListener("click", () => {
      this.submitClaimCode();
    });
    this.elements.claimCode.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.submitClaimCode();
      }
    });

    this.elements.clearSelection.addEventListener("click", () => {
      onClearSelection();
      this.setSystemMessage("Identity selection cleared.");
    });
    this.elements.forceReset.addEventListener("click", onForceReset);
    this.elements.toggleCamera.addEventListener("click", onToggleCamera);
    this.elements.presenceLock.addEventListener("change", (event) => {
      onPresenceLockChange(event.target.checked);
    });
    this.elements.pointerTracking.addEventListener("change", (event) => {
      onPointerTrackingChange(event.target.checked);
    });
    this.elements.distanceRange.addEventListener("input", (event) => {
      onDistanceChange(event.target.value);
    });

    this.renderParticipantList();
  }

  setSystemMessage(message) {
    this.elements.systemMessage.textContent = message;
  }

  submitClaimCode() {
    const entryCode = this.elements.claimCode.value.trim();
    const result = this.onClaimEntryCode(entryCode);

    if (!result?.ok) {
      this.setSystemMessage(result?.message || "Unable to load an event claim for that code.");
      return;
    }

    this.setSystemMessage(result.message);
    this.elements.claimCode.value = "";

    if (result.personId) {
      this.lastSelectedId = result.personId;
      this.syncSelectedState(result.personId);
    }
  }

  render({ snapshot, tracking, tracker }) {
    const copy = STATE_COPY[snapshot.state];
    const selectedProfile = snapshot.selectedProfile;
    const activeProfile = snapshot.activeProfile;
    const titleProfile = activeProfile || selectedProfile;

    this.elements.stateChip.textContent = copy.chip;
    this.elements.stateChip.dataset.state = snapshot.state;
    this.elements.runtimeCopy.textContent = copy.runtime;
    this.elements.sceneKicker.textContent = copy.kicker;
    this.elements.sceneTitle.textContent = titleProfile
      ? `${titleProfile.display_name}`
      : copy.title;
    this.elements.sceneBody.textContent = titleProfile
      ? `${titleProfile.place_label} | ${titleProfile.place_type}`
      : copy.body;
    this.elements.trackerStatus.textContent = tracking.cameraStatus;
    this.elements.toggleCamera.textContent = tracker.cameraEnabled ? "Disable camera" : "Enable camera";
    this.elements.metricSource.textContent = tracking.source[0].toUpperCase() + tracking.source.slice(1);
    this.elements.metricPresence.textContent = tracking.presence ? "Yes" : "No";
    this.elements.metricVelocity.textContent = tracking.velocity.toFixed(2);
    this.elements.metricDwell.textContent = `${(tracking.presenceDurationMs / 1000).toFixed(1)}s`;
    this.elements.metricSelected.textContent = selectedProfile ? selectedProfile.display_name : "None";
    this.elements.metricIdentitySource.textContent = snapshot.identitySource.replace(/_/g, " ");
    this.elements.metricConfidence.textContent = tracking.confidence.toFixed(2);

    if (this.lastSelectedId !== (selectedProfile?.person_id || null)) {
      this.lastSelectedId = selectedProfile?.person_id || null;
      this.syncSelectedState(this.lastSelectedId);
    }
  }

  renderParticipantList() {
    this.elements.list.replaceChildren(
      ...this.filteredParticipants.map((profile) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "participant-button";
        button.dataset.personId = profile.person_id;
        button.innerHTML = `
          <span class="participant-name">${profile.display_name}</span>
          <span class="participant-meta">${profile.place_label}</span>
        `;
        button.addEventListener("click", () => {
          this.onSelectProfile(profile.person_id);
          this.syncSelectedState(profile.person_id);
        });
        return button;
      })
    );
  }

  syncSelectedState(selectedId) {
    const buttons = this.elements.list.querySelectorAll(".participant-button");
    buttons.forEach((button) => {
      button.classList.toggle("is-selected", button.dataset.personId === selectedId);
    });
  }
}

import { ParticleRenderer } from "./renderer/particle-renderer.js";
import { loadConfig } from "./services/config-service.js";
import { consumeEventClaim, fetchLatestEventClaim } from "./services/event-claim-bridge.js";
import { loadEventConsents } from "./services/event-consent-service.js";
import { EventIdentityService } from "./services/identity-service.js";
import { loadParticipants } from "./services/profile-service.js";
import { InteractionStateMachine } from "./services/state-machine.js";
import { StripeLoader } from "./services/stripe-loader.js";
import { LocalTracker } from "./tracking/local-tracker.js";
import { ControlPanel } from "./ui/control-panel.js";

const sceneShell = document.getElementById("scene-shell");
const canvas = document.getElementById("scene");
const trackerPreview = document.getElementById("tracker-preview");

async function boot() {
  const [config, participants, eventConsents] = await Promise.all([
    loadConfig(),
    loadParticipants(),
    loadEventConsents()
  ]);

  const stripeLoader = new StripeLoader();
  const stripeCache = await stripeLoader.preload(participants);
  const tracker = new LocalTracker(sceneShell, config, trackerPreview);
  const stateMachine = new InteractionStateMachine(config, participants);
  const identityService = new EventIdentityService(participants, eventConsents);
  const renderer = new ParticleRenderer(canvas, config, stripeCache);
  const selectIdentity = (selection, message) => {
    if (!selection) {
      return false;
    }

    stateMachine.selectProfile(selection.personId, selection);
    if (message) {
      panel.setSystemMessage(message);
    }
    return true;
  };
  const panel = new ControlPanel({
    participants,
    onSelectProfile: (personId) => {
      const selection = identityService.resolveManualSelection(personId);
      if (!selection) {
        return;
      }

      selectIdentity(selection, `Manual fallback selected ${selection.displayName}.`);
    },
    onClaimEntryCode: (entryCode) => {
      const selection = identityService.resolveEntryCode(entryCode);

      if (!selection) {
        return {
          ok: false,
          message: "No active event claim matched that code."
        };
      }

      selectIdentity(selection);

      return {
        ok: true,
        personId: selection.personId,
        message: `Loaded pre-consented event claim for ${selection.displayName}.`
      };
    },
    onClearSelection: () => stateMachine.clearSelection(),
    onForceReset: () => stateMachine.forceReset(),
    onToggleCamera: () => tracker.toggleCamera(),
    onPresenceLockChange: (enabled) => tracker.setManualPresence(enabled),
    onPointerTrackingChange: (enabled) => tracker.setUsePointer(enabled),
    onDistanceChange: (value) => tracker.setDistance(value)
  });

  panel.setSystemMessage(
    `Renderer is live. Camera startup is being attempted in the background, with pointer fallback still available. ${identityService.getActiveConsentCount()} active event claims are loaded for testing.`
  );

  tracker.initialize().then((cameraEnabled) => {
    panel.setSystemMessage(
      cameraEnabled
        ? `Renderer is live. Camera tracking started successfully, with pointer fallback still available. ${identityService.getActiveConsentCount()} active event claims are loaded for testing.`
        : `Renderer is live. Camera did not start, so pointer fallback remains active. ${identityService.getActiveConsentCount()} active event claims are loaded for testing.`
    );
  });

  let claimPollInFlight = false;
  window.setInterval(async () => {
    if (claimPollInFlight) {
      return;
    }

    if (stateMachine.state === "REVEAL" || stateMachine.state === "DISPLAY") {
      return;
    }

    claimPollInFlight = true;

    try {
      const { claim } = await fetchLatestEventClaim();
      if (!claim || claim.consumed) {
        return;
      }

      const selection = identityService.resolveConsentClaim(claim.consentId);
      if (!selection) {
        await consumeEventClaim(claim.claimId);
        panel.setSystemMessage("A phone enrollment claim arrived, but it was no longer valid.");
        return;
      }

      selectIdentity(selection, `Received phone enrollment claim for ${selection.displayName}.`);
      await consumeEventClaim(claim.claimId);
    } catch (error) {
      panel.setSystemMessage(`Phone claim bridge is unavailable: ${error.message}`);
    } finally {
      claimPollInFlight = false;
    }
  }, 1000);

  let lastFrame = performance.now();

  function frame(now) {
    const deltaSeconds = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;

    const tracking = tracker.update(now, deltaSeconds);
    const snapshot = stateMachine.update(now, tracking);
    tracker.setFrozen(snapshot.freezeTracking, tracking);
    const activeStripe = snapshot.activeProfile
      ? stripeCache.get(snapshot.activeProfile.person_id)
      : stripeCache.get("generic");

    renderer.render(now, deltaSeconds, tracking, snapshot, activeStripe);
    panel.render({ snapshot, tracking, tracker });

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

boot().catch((error) => {
  const message = document.querySelector("[data-system-message]");
  if (message) {
    message.textContent = `Boot failed: ${error.message}`;
  }
  console.error(error);
});

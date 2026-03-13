import { loadEventConsents } from "./services/event-consent-service.js";
import { submitEventClaim } from "./services/event-claim-bridge.js";
import { loadParticipants } from "./services/profile-service.js";

const elements = {
  originChip: document.querySelector("[data-origin-chip]"),
  search: document.getElementById("guest-search"),
  list: document.getElementById("guest-list"),
  selectionCard: document.getElementById("selection-card"),
  selectedName: document.getElementById("selected-name"),
  selectedPlace: document.getElementById("selected-place"),
  consentCheck: document.getElementById("consent-check"),
  confirmEnrollment: document.getElementById("confirm-enrollment"),
  successCard: document.getElementById("success-card"),
  successName: document.getElementById("success-name"),
  successPlace: document.getElementById("success-place"),
  successCode: document.getElementById("success-code"),
  successMessage: document.getElementById("success-message"),
  copyCode: document.getElementById("copy-code")
};

const state = {
  records: [],
  filteredRecords: [],
  selectedRecord: null
};

function formatOrigin() {
  const path = `${window.location.origin}/enroll.html`;
  elements.originChip.textContent = path;
}

function buildRecords(participants, eventConsents) {
  const participantMap = new Map(participants.map((profile) => [profile.person_id, profile]));

  return eventConsents
    .map((consent) => {
      const profile = participantMap.get(consent.person_id);
      if (!profile || !profile.consent_enabled) {
        return null;
      }

      return {
        consentId: consent.consent_id,
        personId: profile.person_id,
        displayName: profile.display_name,
        placeLabel: profile.place_label,
        placeType: profile.place_type,
        entryCode: consent.entry_code,
        expiresAt: consent.expires_at
      };
    })
    .filter(Boolean);
}

function renderGuestList() {
  elements.list.replaceChildren(
    ...state.filteredRecords.map((record) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "guest-button";
      button.dataset.personId = record.personId;
      button.innerHTML = `
        <span class="guest-name">${record.displayName}</span>
        <span class="guest-meta">${record.placeLabel}</span>
      `;
      button.addEventListener("click", () => selectRecord(record.personId));
      return button;
    })
  );

  syncSelectedState();
}

function syncSelectedState() {
  const buttons = elements.list.querySelectorAll(".guest-button");
  buttons.forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.personId === state.selectedRecord?.personId);
  });
}

function selectRecord(personId) {
  state.selectedRecord = state.records.find((record) => record.personId === personId) || null;
  elements.consentCheck.checked = false;
  elements.successCard.hidden = true;

  if (!state.selectedRecord) {
    elements.selectionCard.hidden = true;
    syncSelectedState();
    return;
  }

  elements.selectionCard.hidden = false;
  elements.selectedName.textContent = state.selectedRecord.displayName;
  elements.selectedPlace.textContent = `${state.selectedRecord.placeLabel} | ${state.selectedRecord.placeType}`;
  syncSelectedState();
}

function applyFilter() {
  const query = elements.search.value.trim().toLowerCase();
  state.filteredRecords = state.records.filter((record) => {
    return (
      record.displayName.toLowerCase().includes(query) ||
      record.placeLabel.toLowerCase().includes(query)
    );
  });

  renderGuestList();
}

function persistEnrollment(record) {
  localStorage.setItem("stripes-origin-last-enrollment", JSON.stringify({
    consentId: record.consentId,
    personId: record.personId,
    entryCode: record.entryCode,
    enrolledAt: new Date().toISOString()
  }));
}

async function copyCode() {
  if (!state.selectedRecord) {
    return;
  }

  try {
    await navigator.clipboard.writeText(state.selectedRecord.entryCode);
    elements.successMessage.textContent = "Code copied. For the current prototype, paste it into the operator console on the event machine.";
  } catch {
    elements.successMessage.textContent = "Copy was blocked on this device. You can still read the code directly from the card.";
  }
}

async function confirmEnrollment() {
  if (!state.selectedRecord) {
    return;
  }

  if (!elements.consentCheck.checked) {
    elements.successCard.hidden = false;
    elements.successName.textContent = state.selectedRecord.displayName;
    elements.successPlace.textContent = `${state.selectedRecord.placeLabel} | ${state.selectedRecord.placeType}`;
    elements.successCode.textContent = state.selectedRecord.entryCode;
    elements.successMessage.textContent = "Consent must be accepted before this enrollment can be used.";
    return;
  }

  persistEnrollment(state.selectedRecord);
  elements.confirmEnrollment.disabled = true;

  try {
    await submitEventClaim({
      consentId: state.selectedRecord.consentId,
      personId: state.selectedRecord.personId,
      entryCode: state.selectedRecord.entryCode,
      displayName: state.selectedRecord.displayName,
      placeLabel: state.selectedRecord.placeLabel,
      source: "phone_enrollment"
    });
  } catch (error) {
    elements.successCard.hidden = false;
    elements.successName.textContent = `${state.selectedRecord.displayName} is almost checked in`;
    elements.successPlace.textContent = `${state.selectedRecord.placeLabel} | ${state.selectedRecord.placeType}`;
    elements.successCode.textContent = state.selectedRecord.entryCode;
    elements.successMessage.textContent = `Enrollment saved on this phone, but the event machine did not receive the claim yet: ${error.message}`;
    elements.confirmEnrollment.disabled = false;
    return;
  }

  elements.confirmEnrollment.disabled = false;
  elements.successCard.hidden = false;
  elements.successName.textContent = `${state.selectedRecord.displayName} is checked in`;
  elements.successPlace.textContent = `${state.selectedRecord.placeLabel} | ${state.selectedRecord.placeType}`;
  elements.successCode.textContent = state.selectedRecord.entryCode;
  elements.successMessage.textContent =
    "The event machine has received this claim. The artwork still tracks from the main display camera, not from your phone camera.";
}

async function boot() {
  formatOrigin();
  const [participants, eventConsents] = await Promise.all([
    loadParticipants(),
    loadEventConsents()
  ]);

  state.records = buildRecords(participants, eventConsents);
  state.filteredRecords = state.records;
  renderGuestList();

  elements.search.addEventListener("input", applyFilter);
  elements.confirmEnrollment.addEventListener("click", confirmEnrollment);
  elements.copyCode.addEventListener("click", copyCode);
}

boot().catch((error) => {
  elements.originChip.textContent = `Unable to load enrollment flow: ${error.message}`;
});

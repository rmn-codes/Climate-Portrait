function normalizeEntryCode(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

function toTimestamp(value) {
  if (!value) {
    return Number.POSITIVE_INFINITY;
  }

  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

export class EventIdentityService {
  constructor(participants, eventConsents = []) {
    this.participantMap = new Map(participants.map((profile) => [profile.person_id, profile]));
    this.eventConsents = eventConsents.map((record) => ({
      ...record,
      normalizedEntryCode: normalizeEntryCode(record.entry_code)
    }));
    this.eventConsentMap = new Map(this.eventConsents.map((record) => [record.consent_id, record]));
  }

  resolveManualSelection(personId) {
    const profile = this.participantMap.get(personId);

    if (!profile || !profile.consent_enabled) {
      return null;
    }

    return this.createSelection(profile, {
      source: "manual_fallback",
      verified: false
    });
  }

  resolveEntryCode(entryCode, now = Date.now()) {
    const normalizedCode = normalizeEntryCode(entryCode);

    if (!normalizedCode) {
      return null;
    }

    const consent = this.eventConsents.find((record) => record.normalizedEntryCode === normalizedCode);

    if (!this.isConsentActive(consent, now)) {
      return null;
    }

    const profile = this.participantMap.get(consent.person_id);
    if (!profile || !profile.consent_enabled) {
      return null;
    }

    return this.createSelection(profile, {
      source: "event_entry_claim",
      consentId: consent.consent_id,
      entryCode: consent.normalizedEntryCode,
      verificationMode: consent.verification_mode || "entry_code",
      verified: true
    });
  }

  resolveVerifiedConsent(consentId, confidence = 1, now = Date.now()) {
    const consent = this.eventConsentMap.get(consentId);

    if (!this.isConsentActive(consent, now)) {
      return null;
    }

    const profile = this.participantMap.get(consent.person_id);
    if (!profile || !profile.consent_enabled) {
      return null;
    }

    return this.createSelection(profile, {
      source: "verified_event_claim",
      consentId: consent.consent_id,
      entryCode: consent.normalizedEntryCode,
      verificationMode: consent.verification_mode || "face_template",
      verified: true,
      confidence
    });
  }

  resolveConsentClaim(consentId, now = Date.now()) {
    const consent = this.eventConsentMap.get(consentId);

    if (!this.isConsentActive(consent, now)) {
      return null;
    }

    const profile = this.participantMap.get(consent.person_id);
    if (!profile || !profile.consent_enabled) {
      return null;
    }

    return this.createSelection(profile, {
      source: "phone_enrollment_claim",
      consentId: consent.consent_id,
      entryCode: consent.normalizedEntryCode,
      verificationMode: "phone_enrollment",
      verified: true
    });
  }

  getActiveConsentCount(now = Date.now()) {
    return this.eventConsents.filter((record) => this.isConsentActive(record, now)).length;
  }

  isConsentActive(consent, now = Date.now()) {
    if (!consent) {
      return false;
    }

    if (consent.revoked) {
      return false;
    }

    return toTimestamp(consent.expires_at) >= now;
  }

  createSelection(profile, metadata = {}) {
    return {
      personId: profile.person_id,
      displayName: profile.display_name,
      claimedAt: new Date().toISOString(),
      ...metadata
    };
  }
}

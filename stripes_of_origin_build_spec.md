# Stripes of Origin - Prototype Build Spec

## 1. Purpose

Build a consent-based interactive artwork for a single event installation. The piece presents an abstract red/blue/white particle field that tracks a participant's movement in front of a screen. Once a participant has pre-consented and the system verifies that they are the enrolled guest in front of the work, the particle field progressively resolves into climate warming stripes associated with that participant's selected place of origin, hometown, or other approved location.

This document is the implementation basis for the current prototype.

---

## 2. Project goals

### Primary goals
- Create a visually compelling interactive installation that functions as artwork first and information second.
- Track participant movement in real time using a camera.
- Support explicit opt-in identity binding through a consent-based event flow.
- Resolve the abstract field into a location-based warming-stripes visualization.
- Reset smoothly to an ambient idle state after the participant leaves.

### Non-goals
- No covert recognition of unknown people.
- No scraping of social media or arbitrary web profiles.
- No automatic inference of birthplace or personal information.
- No storage of raw camera footage in the prototype.
- No requirement for cloud services at runtime.

---

## 3. Core interaction

### State 1 - Idle
- Full-screen abstract field of drifting particles.
- Colors limited to red, blue, white, and near-neutral interpolations.
- Smaller particles move faster than larger particles.
- Motion is continuous but subtle.

### State 2 - Presence detected
- System detects a person in front of the screen.
- Particle field begins responding to body position and velocity.
- Local density increases around the participant's tracked position.
- The field should feel aware but not yet personalized.

### State 3 - Identity binding
- Participant has already opted in through a QR enrollment flow at event entry.
- System attempts local verification only for pre-consented guests.
- Manual operator selection remains available as a fallback during prototype tuning.

### State 4 - Reveal
- The field transitions from abstract noise into vertical warming stripes.
- Reveal should occur gradually through alignment, clustering, and sharpening.
- Final image should remain legible long enough for contemplation.

### State 5 - Reset
- After timeout or participant departure, stripes dissolve back into ambient abstraction.
- System returns to idle state without abrupt cuts.

---

## 4. Functional requirements

### 4.1 Tracking
The system shall:
- ingest a live camera feed;
- detect whether a person is present;
- estimate a primary tracked centroid `(x, y)`;
- estimate motion velocity;
- optionally estimate approximate distance or scale;
- smooth noisy tracking input;
- expose tracking data to the rendering engine at interactive speed.

### 4.2 Identity
The system shall:
- support pre-consent enrollment for a single event;
- bind a participant profile only after explicit consent;
- support event-local verification for consenting participants;
- prevent identity display for non-consenting or unverified users;
- retain a manual fallback selection path for operator testing;
- support at least 10 test profiles in the prototype.

### 4.3 Climate asset resolution
The system shall:
- associate each participant profile with a location;
- associate each location with a pre-generated stripe asset for the prototype;
- load the correct stripe asset quickly after identity binding;
- cache assets locally.

### 4.4 Rendering
The system shall:
- render a full-screen particle field at stable frame rate;
- respond to tracking input with visible but elegant motion;
- transition to a stripe composition using particle movement rather than a flat image swap;
- support display resolutions up to 4K.

### 4.5 Reset and reliability
The system shall:
- recover cleanly when the tracked person exits the scene;
- auto-reset after configurable inactivity;
- survive app restarts without database corruption;
- support kiosk-style startup on a dedicated machine.

---

## 5. Experience requirements

### Visual tone
- Minimal, atmospheric, and high-design.
- More gallery installation than dashboard.
- No UI chrome on the main display.
- Typography, if used, should be sparse and quiet.

### Motion tone
- Particles should not behave like a video game.
- Motion should feel fluid, inertial, and slightly atmospheric.
- Reveal should feel earned through participant presence and stillness.

### Interaction tone
- The public display should feel magical and low-friction.
- Consent should happen off-screen or before arrival at the artwork.
- The main display should avoid visible name-picking whenever possible.

---

## 6. Recommended prototype architecture

### 6.1 High-level architecture

```text
Camera
  -> Tracking Service
  -> Verification Service
  -> Shared State / Local API
  -> Visual Engine

Entry QR Enrollment UI
  -> Consent + Enrollment Service
  -> Profile Service
  -> Event Consent Store

Profile Database
  -> Profile Service

Stripe Asset Cache
  -> Visual Engine

Operator Fallback UI
  -> Shared State / Local API
  -> Visual Engine
```

### 6.2 Suggested implementation split

### Option A - Browser-first prototype
- Frontend renderer: browser canvas
- Tracking: browser camera processing or local helper service
- Verification: local-only service or in-browser template matching
- Enrollment: local web app opened by QR code
- Database: JSON or SQLite

### Option B - Installation-oriented stack
- Visual engine: TouchDesigner or browser shell
- Tracking: Python service
- Verification: local helper service
- Enrollment: local web app
- Database: SQLite for prototype, heavier storage later if needed

---

## 7. Prototype scope

### 7.1 In scope
- Single display
- Single camera
- Single tracked participant
- Event QR enrollment flow
- Event-local verification for consenting participants
- Manual operator fallback selection UI
- Local profile database
- Pre-generated stripe assets
- Full state machine: idle, detect, identify, reveal, reset

### 7.2 Out of scope
- Multi-person simultaneous interaction
- Recognition of unknown or non-consenting guests
- Social media crawling
- Live climate-data fetching at runtime
- Complex admin permissions
- Audio design
- Multi-screen orchestration

---

## 8. State machine

```text
IDLE
  -> PRESENCE when person detected
PRESENCE
  -> IDENTITY_PENDING when dwell threshold met
  -> IDLE when no person detected
IDENTITY_PENDING
  -> REVEAL when participant is verified or manually selected
  -> IDLE after timeout or no presence
REVEAL
  -> DISPLAY when reveal completes
  -> RESET when participant leaves early
DISPLAY
  -> RESET after dwell timeout or participant departure
RESET
  -> IDLE when reset completes
```

### Suggested timers
- Presence debounce: 300-700 ms
- Identity-pending dwell before prompt: 1.0-2.0 s
- Reveal duration: 2.0-4.0 s
- Display hold: 6.0-12.0 s
- Reset duration: 2.0-5.0 s

All timing should be externally configurable.

---

## 9. Data model

### 9.1 Participant profile

```json
{
  "person_id": "string",
  "display_name": "string",
  "consent_enabled": true,
  "place_label": "Amsterdam, Netherlands",
  "place_type": "city",
  "latitude": 52.3676,
  "longitude": 4.9041,
  "stripe_asset_path": "assets/stripes/amsterdam_nl.svg",
  "notes": "optional"
}
```

### 9.2 Event consent record

```json
{
  "consent_id": "consent_001",
  "person_id": "person_001",
  "event_id": "launch_party_2026",
  "entry_code": "A1C9F2",
  "consented_at": "2026-03-13T18:15:00-04:00",
  "expires_at": "2026-03-14T01:00:00-04:00",
  "verification_status": "ENROLLED",
  "verification_mode": "face_template",
  "template_id": "tmpl_person_001",
  "revoked": false
}
```

### 9.3 Runtime interaction state

```json
{
  "presence": true,
  "tracked_x": 0.42,
  "tracked_y": 0.61,
  "distance_estimate": 0.53,
  "velocity": 0.14,
  "dwell_time_seconds": 3.8,
  "active_person_id": "person_003",
  "identity_source": "verified_event_claim",
  "state": "REVEAL"
}
```

---

## 10. File structure suggestion

```text
/stripes-of-origin
  /app
    /renderer
    /ui
    /services
    /tracking
  /data
    participants.json
    event-consents.json
  /assets
    /stripes
  /config
    default.json
  README.md
  stripes_of_origin_build_spec.md
```

---

## 11. Rendering logic

### 11.1 Particle field
The renderer should support:
- at least 2 particle scales;
- per-particle color assignment from a constrained palette;
- low-frequency drift noise;
- localized attraction toward the participant centroid;
- turbulence based on participant velocity;
- density falloff with radial distance from tracked position.

### 11.2 Transition to stripes
The reveal should occur in stages:
1. establish weak alignment guides;
2. move the existing particle field into the stripe composition;
3. bias particle colors toward the stripe asset colors;
4. reduce noise amplitude;
5. sharpen stripe legibility;
6. optionally fade in minimal text.

### Explicit requirement
Do not implement the reveal as a flat alpha crossfade between two fullscreen images. It should remain particle-based as long as possible.

---

## 12. Tracking and verification requirements

### Tracking output
- single tracked participant centroid
- bounding-box scale or depth proxy
- smoothed velocity
- presence boolean
- timestamped state updates

### Verification output
- verified participant claim or no-claim result
- confidence score
- consent record reference
- expiry status

### Acceptance criteria
- stable tracking in typical indoor party lighting;
- acceptable performance on a dedicated Windows machine;
- no visible renderer lag caused by verification;
- graceful failure when camera disconnects or verification confidence is too low.

---

## 13. Enrollment and fallback UI

### Entry QR enrollment requirements
- guest scans a QR code on their phone at event entry;
- guest reviews and accepts the consent copy;
- guest confirms or enters display name and place;
- guest captures a verification template for this event only;
- guest receives confirmation that the installation can recognize them during the event.

### Operator fallback requirements
- manual selection remains available off the public display;
- operator can trigger a profile if verification is uncertain;
- operator can clear an active identity binding.

---

## 14. Configuration

Use a single config file for prototype tuning, including:
- timing thresholds;
- particle tuning;
- event identifier;
- claim timeout;
- verification confidence thresholds;
- event cleanup policy.

---

## 15. Privacy and ethics requirements

The prototype shall:
- require explicit identity consent before enrollment;
- restrict automatic identity binding to pre-consented event guests only;
- avoid biometric identification of unknown people;
- avoid internet person search;
- store no raw video unless specifically enabled for debugging;
- keep all participant data local in the prototype;
- support deletion of participant profiles;
- support deletion of event consent records and verification templates after the event.

Add a visible notice near the piece stating:
- that movement is being tracked for interaction;
- that identity is opt-in and event-specific;
- that the prototype does not scrape personal social-media accounts.

---

## 16. Performance targets

### Minimum targets
- renderer: 30 FPS minimum, 60 FPS preferred
- input-to-response latency: under 150 ms preferred
- identity-to-reveal start: under 500 ms once a claim is verified
- reveal asset load: no visible blocking stutter

### Stability targets
- unattended operation for the duration of the party
- auto-recovery from participant departure
- auto-recovery from temporary camera interruption if feasible

---

## 17. Testing plan

### 17.1 Visual testing
- idle state reads well from across the room;
- motion response feels proportional and not jittery;
- reveal is legible but not too fast;
- reset is graceful.

### 17.2 Interaction testing
- guest can understand the entry enrollment without instruction overload;
- the artwork still feels magical when the guest approaches later;
- no accidental identity activation for non-consenting guests;
- manual fallback works reliably.

### 17.3 Technical testing
- startup and relaunch behavior;
- camera disconnect behavior;
- missing stripe asset fallback behavior;
- invalid consent record handling;
- low-light tracking behavior;
- expired-event cleanup behavior.

---

## 18. Fallback logic

If tracking fails:
- remain in idle mode;
- do not crash renderer;
- show no error on public display.

If verification fails or confidence is too low:
- remain in anonymous motion-reactive mode;
- do not guess at identity;
- allow operator fallback if enabled.

If selected profile has no stripe asset:
- show a generic climate stripe placeholder;
- log the error privately.

---

## 19. Deliverables for first prototype

### Required deliverables
- runnable local prototype
- source code repository
- participant profile seed file
- event consent seed file
- 10 sample stripe assets
- configuration file
- readme with setup and run instructions

### Bonus deliverables
- operator UI
- entry enrollment UI
- event cleanup tool
- screen recording of typical interaction

---

## 20. Suggested development order

1. build the idle particle field;
2. add camera-driven tracking input;
3. add motion mapping and smoothing;
4. add participant-selection UI;
5. add event QR enrollment and consent capture;
6. add event-local verification plumbing with manual fallback;
7. load stripe assets by profile;
8. implement reveal choreography;
9. implement reset logic;
10. harden for unattended operation.

## 20.1 Current workplan

1. Keep the existing renderer and manual roster working as a fallback path.
2. Add an event consent data model for guests who enroll at entry.
3. Add a QR enrollment flow that captures consent, participant metadata, and a local verification template.
4. Add an identity service at the artwork that can receive a verified guest claim without requiring a visible name click.
5. Gate automatic reveals so they only occur for enrolled guests during the active event window.
6. Add event cleanup and deletion tools so all consent artifacts can be removed after the party.

---

## 21. Open questions

These should be resolved before production but do not block prototype build:
- final platform: browser-based renderer vs TouchDesigner;
- final camera type and mounting position;
- final display size and resolution;
- whether text appears on main screen;
- whether hometown is self-declared or curator-assigned;
- whether the entry flow captures a selfie or a short guided face scan;
- whether verification runs fully in-browser or via a local helper service.

---

## 22. Build instruction for AI coding assistant

Use this instruction block when bootstrapping development:

```text
Build a local prototype for an interactive artwork called "Stripes of Origin."

The prototype has four major parts:
1. a fullscreen visual renderer showing an abstract red/blue/white particle field;
2. a camera tracking service that outputs a single participant centroid, motion velocity, and presence state;
3. a local participant identity system that supports event QR enrollment, pre-consent, and a manual fallback UI;
4. a reveal system that transitions the particle field into a preloaded climate warming-stripes asset associated with the verified participant.

Technical constraints:
- local-only runtime;
- no social scraping;
- no recognition of unknown people;
- no storage of raw camera footage;
- smooth state machine transitions;
- configurable timing and particle settings;
- code organized for maintainability.

The prototype should implement these states:
IDLE, PRESENCE, IDENTITY_PENDING, REVEAL, DISPLAY, RESET.

Start by building the renderer and state machine first, then tracking and profile input, then connect identity binding and verification.
```

---

## 23. Definition of done for prototype

The prototype is complete when:
- a participant walks in front of the screen and sees a motion-reactive field;
- a pre-consented event guest can trigger their reveal without clicking their name on the public display;
- the system resolves into the correct climate stripe composition;
- the piece resets cleanly after interaction;
- the system can run locally and repeatedly without manual intervention.

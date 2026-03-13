export async function loadEventConsents() {
  const response = await fetch("./data/event-consents.json");

  if (!response.ok) {
    throw new Error(`Unable to load event consents: ${response.status}`);
  }

  return response.json();
}

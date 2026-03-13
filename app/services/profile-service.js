export async function loadParticipants() {
  const response = await fetch("./data/participants.json");

  if (!response.ok) {
    throw new Error(`Unable to load participants: ${response.status}`);
  }

  return response.json();
}

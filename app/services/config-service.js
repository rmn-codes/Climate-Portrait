export async function loadConfig() {
  const response = await fetch("./config/default.json");

  if (!response.ok) {
    throw new Error(`Unable to load config: ${response.status}`);
  }

  return response.json();
}

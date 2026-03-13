async function expectJson(response, message) {
  if (!response.ok) {
    throw new Error(`${message}: ${response.status}`);
  }

  return response.json();
}

export async function submitEventClaim(claim) {
  const response = await fetch("./api/event-claims", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(claim)
  });

  return expectJson(response, "Unable to submit event claim");
}

export async function fetchLatestEventClaim() {
  const response = await fetch("./api/event-claims/latest", {
    cache: "no-store"
  });

  return expectJson(response, "Unable to fetch latest event claim");
}

export async function consumeEventClaim(claimId) {
  const response = await fetch("./api/event-claims/consume", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ claimId })
  });

  return expectJson(response, "Unable to consume event claim");
}

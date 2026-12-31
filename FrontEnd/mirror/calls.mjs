const name = "Ала-Тоо · Демо";
const id = "demo-line";
export function line() {
  return {
    id,
    name,
    enabled: true,
    seen: Date.now(),
    verified: Date.now(),
    receiving: true,
    online: true,
  };
}

export function makeCall(
  db,
  owner,
  person,
  direction,
  start,
  duration,
  callId,
) {
  const order = db.deals.find((d) => d.contactId === person.id);
  return {
    connectionId: id,
    callId,
    line: name,
    direction,
    employee: owner.name,
    extension: "101",
    client: person.name,
    contactId: person.id,
    phone: person.phone,
    dealId: order?.id ?? null,
    dealNumber: order?.number,
    started: new Date(start).toISOString(),
    answered: duration ? new Date(start + 4000).toISOString() : null,
    ended: new Date(
      start + (duration ? duration + 4 : 16) * 1000,
    ).toISOString(),
    category: duration
      ? "answered"
      : direction === "inbound"
        ? "missed"
        : "noanswer",
  };
}

export function journal(db, owner, params, time = Date.now()) {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  const span = time - day.getTime();
  const people = db.people.filter((p) => p.phone);
  const examples = [];
  if (people.length) {
    for (let i = 0; i < 14; i++) {
      const inbound = i % 3 !== 2;
      const offset = (Math.min(span * 0.85, 8 * 3600000) * ((i % 9) + 1)) / 10;
      const start = time - offset - (i >= 9 ? 86400000 : 0);
      const duration = i % 4 === 1 || offset < 260000 ? 0 : 42 + i * 13;
      const row = makeCall(
        db,
        owner,
        people[i % people.length],
        inbound ? "inbound" : "outbound",
        start,
        duration,
        "sample-" + i,
      );
      if (i === 4) {
        row.category = "outside";
        row.outside = true;
        row.answered = null;
      }
      if (i === 6) {
        row.category = "returned";
        row.answered = null;
        row.callback = makeCall(
          db,
          owner,
          people[i % people.length],
          "outbound",
          start + 30000,
          62,
          "callback-" + i,
        );
        examples.push(row.callback);
      }
      examples.push(row);
    }
  }
  const term = params.search?.trim().toLowerCase() || "";
  const rows = [...(db.calls || []), ...examples]
    .filter(
      (c) =>
        (!params.contactId || c.contactId === params.contactId) &&
        c.started >= params.from &&
        c.started < params.until &&
        [c.client, c.phone, c.extension, c.employee].some((v) =>
          v?.toLowerCase().includes(term),
        ),
    )
    .sort((a, b) => b.started.localeCompare(a.started));
  const groups = { all: rows };
  for (const key of [
    "missed",
    "outside",
    "returned",
    "inbound",
    "outbound",
    "answered",
  ]) {
    groups[key] = rows.filter((c) =>
      key === "answered"
        ? !!c.answered
        : c.direction === key || c.category === key,
    );
  }
  const list = groups[params.filter] || rows;
  const first = ((params.page || 1) - 1) * 25;
  return {
    items: list.slice(first, first + 25),
    total: list.length,
    counts: Object.fromEntries(
      Object.entries(groups).map(([key, items]) => [key, items.length]),
    ),
    outsidePending: groups.outside.length,
  };
}

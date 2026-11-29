// Preserve Eastern wall-clock time for the grouped weekly service across DST.
function nextServiceWeek(current) {
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(current).map(part => [part.type, part.value]));
  const target = Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day) + 7, Number(fields.hour), Number(fields.minute));
  let value = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
    const correction = target - Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    value += correction; if (!correction) break;
  }
  return new Date(value);
}
module.exports = { nextServiceWeek };

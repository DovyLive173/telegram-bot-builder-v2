# Recipe: Booking / Appointment

## When to use
Reservations, appointments, classes, services. Calendar UI in Mini App,
location for nearby providers, Stars deposit to confirm, reminders via bot.

## Architecture
- **Mini App:** Calendar (custom or `@telegram-apps/telegram-ui` extensions),
  service picker, time slot selection, location, deposit checkout.
- **Bot:** sends booking confirmations, reminders (1h before), cancellation
  flow, no-show penalty handling.
- **Backend:** `/api/services`, `/api/availability?date=&service_id=`,
  `/api/bookings`, `/api/bookings/:id/cancel`.
- **DB:** `services`, `availability_slots`, `bookings`, `payments`.

## Mini App — service + slot picker

```tsx
// Step 1: pick service
<List>
  <Section header="Choose a service">
    {services.map(s => (
      <Cell
        key={s.id}
        subtitle={`${s.duration_min} min · ⭐ ${s.deposit}`}
        onClick={() => setService(s)}
      >
        {s.title}
      </Cell>
    ))}
  </Section>
</List>

// Step 2: pick slot (call /api/availability)
<List>
  {slots.map(slot => (
    <Cell
      key={slot.id}
      onClick={() => setSlot(slot)}
      after={selected?.id === slot.id ? "✓" : null}
    >
      {formatTime(slot.start_at)}
    </Cell>
  ))}
</List>
```

## Location for nearby providers

```tsx
import { locationManager } from "@telegram-apps/sdk-react";

async function findNearby() {
  if (!locationManager.isAvailable()) return showCityPicker();
  await locationManager.mount();
  if (!locationManager.isAccessGranted()) {
    const granted = await locationManager.openSettings();
    if (!granted) return showCityPicker();
  }
  const loc = await locationManager.requestLocation();
  if (!loc) return;
  const providers = await api("GET", `/api/providers?lat=${loc.latitude}&lng=${loc.longitude}`);
  setProviders(providers);
}
```

## Deposit checkout

Same Stars flow as `ecommerce.md`. Encode `booking_id` in payload:

```ts
// Backend: create tentative booking, then invoice
app.post("/api/bookings", telegramAuth({ expiresIn: 300 }), async (c) => {
  const user = c.get("tgUser");
  const { service_id, slot_id } = await c.req.json();

  // Reserve slot (transactional, fail if taken)
  const booking = await db.transaction(async (tx) => {
    const slot = await tx.query.slots.findFirst({ where: eq(slots.id, slot_id) });
    if (!slot || slot.booked_by) throw new Error("slot_taken");
    const [b] = await tx.insert(bookings).values({
      user_id: user.id,
      service_id,
      slot_id,
      status: "tentative",
      tentative_until: new Date(Date.now() + 10 * 60 * 1000),
    }).returning();
    await tx.update(slots).set({ booked_by: user.id }).where(eq(slots.id, slot_id));
    return b;
  });

  const url = await bot.api.createInvoiceLink(
    "Booking deposit",
    `Deposit for ${booking.service_title}`,
    JSON.stringify({ booking_id: booking.id, user_id: user.id }),
    "", "XTR",
    [{ label: "Deposit", amount: booking.deposit_stars }],
  );
  return c.json({ url, booking_id: booking.id });
});
```

## Reminder via bot

```ts
// Cloudflare Cron Trigger every 5 min
export default {
  async scheduled(event: ScheduledEvent, env: Env) {
    const upcoming = await db.query.bookings.findMany({
      where: and(
        gte(bookings.start_at, new Date()),
        lte(bookings.start_at, new Date(Date.now() + 60 * 60 * 1000)),
        eq(bookings.reminded, false),
      ),
    });
    const bot = new Bot(env.BOT_TOKEN, { botInfo: JSON.parse(env.BOT_INFO) });
    for (const b of upcoming) {
      try {
        await bot.api.sendMessage(b.user_id, `⏰ Reminder: ${b.service_title} in 1 hour.`);
        await db.update(bookings).set({ reminded: true }).where(eq(bookings.id, b.id));
      } catch (e) {
        if ((e as any).error_code === 403) {
          await db.update(users).set({ is_active: false }).where(eq(users.id, b.user_id));
        }
      }
    }
  },
};
```

## Pitfalls
- **Race conditions on slot booking:** wrap reservation + invoice in a
  transaction with `SELECT ... FOR UPDATE` (Postgres) or optimistic
  locking. Otherwise two users can both pay for the same slot.
- **Tentative slot expiry:** if user doesn't pay within N min, release
  the slot. Run a cleanup cron.
- **No-show:** keep deposit; consider banning users with high no-show
  rates from booking again.
- **Time zones:** store all times in UTC; display in user's local TZ
  detected from their device.

## Variants
- **Group classes:** allow N participants per slot; track
  `current_count` against `max_count`.
- **Recurring appointments:** weekly slots auto-generated; cancel one
  vs the series.

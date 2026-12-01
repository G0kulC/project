# MaskLine call masking: integration guide

This guide shows how to connect your app to MaskLine so your customers and drivers can call each other without seeing each other's real phone numbers.

**Base URL:** `https://api-sktaxi.greap.in`

---

## 1. How it works

1. When a trip is booked, your server creates a **booking** with the customer's and the driver's phone numbers.
2. MaskLine returns a **masked number**. Show it in your app in place of the real numbers.
3. The customer or the driver dials the masked number, and MaskLine connects them to the other person.
4. Both phones only ever see the masked number. Neither side learns the other's real number.
5. When the trip ends, your server **closes** the booking. After that, calls to the masked number from those phones are no longer connected.

A booking also expires by itself after its time-to-live; the default is 2 hours.

You can also **start a call from your app**. MaskLine rings the driver first and, when they answer, rings the customer. Both see the masked number.

---

## 2. Credentials

We'll send you:

| Item | Example |
| --- | --- |
| Email | `api@sktaxi.example` |
| Password | Sent separately |

Use these from your **server only**. Never put them in the mobile app.

---

## 3. Authentication

Sign in to get an access token, then send it as a Bearer token on every request.

```http
POST /dashboard/auth/login
Content-Type: application/json

{ "email": "api@sktaxi.example", "password": "…" }
```

Response `200`:

```json
{
  "access_token": "eyJhbGciOi…",
  "token_type": "bearer",
  "expires_in": 900,
  "user": { "...": "..." },
  "tenant": { "...": "..." }
}
```

Use the token on every request:

```http
Authorization: Bearer eyJhbGciOi…
```

**Token rules:**
- **A token lasts 15 minutes** (`expires_in` is in seconds). Keep it in memory and reuse it.
- **When any request returns `401`,** sign in again and retry the request once.
- **Sign-in is limited to 5 attempts per minute per IP address.** Don't sign in before every request.

---

## 4. Phone numbers

- **Indian mobile numbers only.** All of these formats work: `+919876543210`, `919876543210`, `09876543210` and `9876543210`.
- **The customer and the driver must have different numbers.**
- **Responses never contain real numbers,** only the last 4 digits (`phone_last4`).
- **The masked number** is returned in E.164 format, for example `+914447615033`. To dial it from India you can also use `04447615033`.

---

## 5. Endpoints

### 5.1 Create a booking

Call this when a driver is assigned to a trip.

```http
POST /dashboard/bookings
Authorization: Bearer <token>
Content-Type: application/json

{
  "customer_phone": "+919876543210",
  "driver_phone": "+919812345678",
  "booking_ref": "TRIP-8812",
  "ttl_minutes": 120
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `customer_phone` | yes | The customer's mobile number |
| `driver_phone` | yes | The driver's mobile number |
| `booking_ref` | no | Your own trip ID, up to 64 characters. It's returned with the booking so you can match it to your trip. |
| `ttl_minutes` | no | How long the booking stays active: 5 to 10080 minutes (7 days). The default is 120. |

Response `201`:

```json
{
  "id": "ses_hLOcglnfMsOeCgpQ2DYukg",
  "booking_ref": "TRIP-8812",
  "status": "active",
  "masked_number": "+914447615033",
  "participants": [
    { "role": "customer", "phone_last4": "3210" },
    { "role": "driver", "phone_last4": "5678" }
  ],
  "expires_at": "2026-12-01T10:30:00Z",
  "created_at": "2026-12-01T08:30:00Z",
  "closed_at": null
}
```

Store `id` with your trip. Show `masked_number` to both the customer and the driver.

### 5.2 Close a booking

Call this when the trip ends or is cancelled.

```http
POST /dashboard/bookings/{id}/close
Authorization: Bearer <token>
```

Response `200`: the booking, with `"status": "closed"` and `closed_at` set. Calls through the masked number stop connecting immediately.

### 5.3 Delete a booking

Removes a booking permanently, for example a test booking. If it's still active, calls through its masked number stop connecting immediately.

```http
DELETE /dashboard/bookings/{id}
Authorization: Bearer <token>
```

Response `204` with no body. Deleting a booking that doesn't exist, or was already deleted, returns `404`.

To keep a record of the trip, **close** the booking instead (5.2).

### 5.4 Start a call from your app (optional)

This is a "Call driver" or "Call customer" button. MaskLine rings the first person and, when they answer, rings the other.

```http
POST /dashboard/bookings/{id}/call
Authorization: Bearer <token>
Content-Type: application/json

{ "from_role": "driver" }
```

`from_role` is `driver` or `customer`: the person whose phone rings first. The default is `driver`.

Response `200`:

```json
{
  "call_sid": "b5c2…",
  "status": "in-progress",
  "first_role": "driver",
  "masked_number": "+914447615033",
  "message": "Calling the driver now. When they answer, we ring the customer. Both phones show +914447615033."
}
```

Keep `call_sid` if you want to report a problem with a specific call.

### 5.5 Check routing without making a call

This is useful while testing. It answers the question "if this person dialled the masked number right now, who would they reach?" No phone rings.

```http
POST /dashboard/bookings/{id}/simulate-call
Authorization: Bearer <token>
Content-Type: application/json

{ "from_role": "customer" }
```

Response `200`:

```json
{
  "connected": true,
  "caller_role": "customer",
  "callee_role": "driver",
  "masked_number": "+914447615033",
  "callee_last4": "5678",
  "message": "The customer dials +914447615033 and is connected to the driver (…5678). Both only ever see +914447615033."
}
```

After the booking is closed or expired, this returns `"connected": false`.

### 5.6 List bookings

```http
GET /dashboard/bookings
Authorization: Bearer <token>
```

Returns your latest 100 bookings, newest first. Each has `status` set to `active`, `closed` or `expired`.

---

## 6. Errors

Every error has the same shape:

```json
{
  "error": {
    "code": "invalid_phone",
    "message": "…",
    "request_id": "req_76658dcbaff00c6a70b684b7"
  }
}
```

| HTTP | `code` | What to do |
| --- | --- | --- |
| 400 | `invalid_phone` | Check the number: it must be an Indian mobile, and the customer and driver must differ. |
| 400 | `invalid_request` | Check the request body against this guide. |
| 401 | `unauthorized` | The token is missing or expired. Sign in again. |
| 403 | `forbidden` | Your account isn't allowed to do this. Contact us. |
| 404 | `not_found` | Unknown booking `id`. |
| 409 | `session_closed`, `session_expired` | The booking is no longer active. Create a new one. |
| 409 | `number_pool_exhausted` | No masked number is free for this customer and driver. Usually one of them still has an active booking; close it first. |
| 429 | `rate_limited` | Too many requests. Wait for the number of seconds in the `Retry-After` header. |
| 502 | `provider_error` | The call couldn't be placed. `message` says why. Try again. |
| 500 | `internal_error` | Something went wrong on our side. Try again, and contact us with the `request_id` if it continues. |

**Contacting support:** include the `request_id` from the error, or the `X-Request-Id` response header. You can also send your own `X-Request-Id` header (8–64 characters of letters, digits, `_` and `-`), and it will be echoed back.

---

## 7. Example: full flow with curl

```sh
BASE=https://api-sktaxi.greap.in

# 1. Sign in
TOKEN=$(curl -s $BASE/dashboard/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"api@sktaxi.example","password":"YOUR_PASSWORD"}' | jq -r .access_token)

# 2. Create a booking
BOOKING=$(curl -s $BASE/dashboard/bookings \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"customer_phone":"+919876543210","driver_phone":"+919812345678","booking_ref":"TRIP-1"}')
echo "$BOOKING"
ID=$(echo "$BOOKING" | jq -r .id)

# 3. Check routing (no phone rings)
curl -s $BASE/dashboard/bookings/$ID/simulate-call \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"from_role":"customer"}'

# 4. Optional: start a real call (the driver's phone rings first)
curl -s $BASE/dashboard/bookings/$ID/call \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"from_role":"driver"}'

# 5. Close the booking when the trip ends
curl -s -X POST $BASE/dashboard/bookings/$ID/close -H "Authorization: Bearer $TOKEN"
```

## 8. Example: Node.js client

```js
const BASE = 'https://api-sktaxi.greap.in';
let token = null;

async function login() {
  const res = await fetch(`${BASE}/dashboard/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.MASKLINE_EMAIL, password: process.env.MASKLINE_PASSWORD }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status}`);
  token = (await res.json()).access_token;
}

async function api(method, path, body) {
  if (!token) await login();
  const send = () =>
    fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  let res = await send();
  if (res.status === 401) {
    await login(); // the token expired: sign in again and retry once
    res = await send();
  }
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error?.message), data.error);
  return data;
}

// When a driver is assigned:
const booking = await api('POST', '/dashboard/bookings', {
  customer_phone: '+919876543210',
  driver_phone: '+919812345678',
  booking_ref: 'TRIP-8812',
});
// Save booking.id with the trip; show booking.masked_number to both people.

// When the trip ends:
await api('POST', `/dashboard/bookings/${booking.id}/close`);
```

---

## 9. Test checklist

Use two real phones, A as the customer and B as the driver.

| # | Step | Expected |
| --- | --- | --- |
| 1 | Create a booking with A as the customer and B as the driver | `201`, with a `masked_number` |
| 2 | Simulate the call with `from_role: customer` | `"connected": true`, and `callee_last4` is B's last 4 digits |
| 3 | From phone A, dial the masked number | Phone B rings and shows the **masked number**, not A's number |
| 4 | From phone B, dial the masked number | Phone A rings and shows the masked number |
| 5 | Start a call with `from_role: driver` | B rings first; after B answers, A rings |
| 6 | Close the booking, then dial the masked number again | Nobody is connected |
| 7 | Create a booking with the same number for both people | `400 invalid_phone` |

**While testing,** each phone number can be in only one active booking on a masked number at a time. If you get `409 number_pool_exhausted`, close the earlier booking for that phone first.

---

## 10. Dashboard

You can also see and manage bookings in the web dashboard: **https://sktaxi.greap.in/login**. Sign in with the same email and password.

# The Bouncer 🚪

> **One-liner:** Text me a product link before you buy it — I'll roast you, make you defend yourself, then lock it based on price.

**Text a product link → Get roasted → Defend yourself → Wait (based on price) → Track your savings.**

An iMessage-native purchase purgatory agent that makes you think twice before impulse buying. Built with [Photon's imessage-kit](https://github.com/photon-hq/imessage-kit).

> *"Your future self will thank you. Or you'll still want that keyboard in 48 hours."*

## Features

- 🔥 **AI Roasts** — Grok analyzes your product link and calls you out
- ⚖️ **Defense Mode** — Explain yourself, but you're still getting locked
- 💰 **Price-Based Purgatory** — Cheap stuff = 6h, big purchases = up to 3 days
- 📊 **Stats Tracking** — See how much money you've saved by waiting
- 🔥 **Streak Tracking** — "5 items passed in a row!" keeps you motivated
- 📅 **Weekly Digest** — See your impulse control progress this week
- ✅ **Outcome Tracking** — "Did you buy it?" follow-up to measure your discipline

## Purgatory Duration by Price

| Price Range | Lock Duration |
|-------------|---------------|
| Under $25   | 6 hours       |
| $25-50      | 12 hours      |
| $50-100     | 24 hours      |
| $100-250    | 36 hours      |
| $250-500    | 48 hours      |
| Over $500   | 72 hours      |

## Demo Video


https://github.com/user-attachments/assets/3be39f86-6eb2-4a04-a66e-c4f2fe15d0df



## How It Works

```
You:     [sends Amazon link to $300 mechanical keyboard]

Bouncer: "Third keyboard this year? Maybe the problem isn't the switches, bestie."

You:     "This one has hot-swappable switches and my current one is dying"

Bouncer: "Valid point about the switches - that IS a real upgrade. But if it's 
         still calling your name in 48 hours, it was meant to be. Locked."

[48 hours later...]

Bouncer: "⏰ Purgatory's over! Still want that mechanical keyboard?
         [link]
         Did you end up buying it? Reply YES or NO."

You:     "no"

Bouncer: "Nice! You passed on the keyboard. 💪 That's the discipline I like to see."

[Anytime...]

You:     "stats"

Bouncer: "📊 Your Impulse Control Stats:

         🔥 Current streak: 5 items passed — On fire!
         🏆 Best streak: 7 items
         
         📅 This week:
            • Passed on 3 items
            • Saved $450
         
         📈 All time:
            • Items in purgatory: 12
            • Passed on: 8
            • Total saved: $1,240
            • Bought anyway: 4
         
         💪 Pass rate: 67% — Not bad, keep it up!"
```

## Architecture

```
┌─────────────┐     ┌──────────────┐     ┌───────────┐
│   iMessage  │────▶│  The Bouncer │────▶│  Grok AI  │
│   (Photon)  │◀────│  State Machine│◀────│  (Roasts) │
└─────────────┘     └──────────────┘     └───────────┘
                           │
                           ▼
                    ┌────────────┐
                    │  Supabase  │
                    │ (Purgatory │
                    │   State)   │
                    └────────────┘
                           │
                           ▼
                    ┌────────────┐
                    │ Cron Job   │ ──▶ Releases after 24h
                    │ (every 1m) │
                    └────────────┘
```

## Setup

### Prerequisites

- **macOS** with iMessage signed in
- **Node.js 18+** (or Bun)
- **xAI (Grok) API key**
- **Supabase account** (free tier works)

### 1. Grant macOS Permissions

Open **System Settings → Privacy & Security → Full Disk Access**

Add your terminal app (Terminal, Warp, VS Code, iTerm, etc.)

### 2. Set Up Supabase

1. Create a new project at [supabase.com](https://supabase.com)
2. Go to **SQL Editor** and run the schema:

```sql
-- Copy contents of supabase-schema.sql and run it
```

Or use the schema file directly:
```bash
cat supabase-schema.sql
```

3. Get your credentials from **Settings → API**:
   - `SUPABASE_URL` (Project URL)
   - `SUPABASE_ANON_KEY` (anon/public key)

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment

```bash
cp .env.example .env
```

Edit `.env`:
```env
XAI_API_KEY=xai-your-key-here
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
ALLOWED_PHONE=+1234567890  # Your phone number
PURGATORY_HOURS=24
```

### 5. Run

```bash
npm start
```

## State Machine

| State | Trigger | Action |
|-------|---------|--------|
| **No active item + URL** | User sends a link | Roast them, save to DB as `PENDING_DEFENSE` |
| **PENDING_DEFENSE** | User replies | Judge defense, lock for 24h as `LOCKED` |
| **LOCKED** | User texts anything | Tell them how long until release |
| **LOCKED + time passed** | Cron job | Send release message + "Did you buy it?", mark `AWAITING_OUTCOME` |
| **AWAITING_OUTCOME** | User replies YES/NO | Record outcome, mark `RELEASED`, show stats message |
| **No active item** | User texts "stats" | Show savings & impulse control stats |
| **No active item + no URL** | User texts random stuff | Show help message |

## Demo Tips

For recording a demo video:

1. Set `PURGATORY_HOURS=0.016` (≈1 minute) in `.env` to show quick release
2. Or manually update `unlock_time` in Supabase to 1 minute from now:

```sql
UPDATE purgatory_items 
SET unlock_time = NOW() + INTERVAL '1 minute'
WHERE status = 'LOCKED';
```

## Project Structure

```
src/
├── index.ts      # Main entry, message handler, state machine
├── db.ts         # Supabase operations
├── prompts.ts    # LLM prompts (Roaster & Judge)
├── scheduler.ts  # Cron job for releases
└── types.ts      # TypeScript types
```

## Configuration

| Variable | Description | Default |
|----------|-------------|---------|
| `XAI_API_KEY` | xAI (Grok) API key | Required |
| `SUPABASE_URL` | Supabase project URL | Required |
| `SUPABASE_ANON_KEY` | Supabase anon key | Required |
| `ALLOWED_PHONE` | Restrict to one number | All |
| `PURGATORY_HOURS` | Override lock duration (for testing) | Auto (price-based) |
| `DEBUG` | Enable verbose logging | false |

## Future Ideas

- **Friends Mode**: Let friends vouch for legitimate purchases to reduce wait time
- **Price Alerts**: "That item you passed on is now 30% off. Still want it?"
- **Wishlist**: Track items you passed on but might want later
- **Categories**: Custom purgatory rules for different product types



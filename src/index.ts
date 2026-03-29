import "dotenv/config";
import { IMessageSDK } from "@photon-ai/imessage-kit";
import {
  initDatabase,
  findActiveItem,
  findAwaitingOutcome,
  createItem,
  updateItem,
  getUserStats,
} from "./db.js";
import {
  initLLM,
  generateRoast,
  judgeDefense,
  generateStatsMessage,
  FALLBACK_MESSAGES,
} from "./prompts.js";
import { startScheduler, stopScheduler } from "./scheduler.js";

// ============================================
// CONFIGURATION
// ============================================
const config = {
  debug: process.env.DEBUG === "true",
  allowedPhone: (process.env.ALLOWED_PHONE || "").trim(), // Empty = allow all
  purgatoryHours: parseInt(process.env.PURGATORY_HOURS || "24", 10),
};

// ============================================
// SENDER FILTERING
// ============================================
function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function comparablePhoneDigits(value: string): string {
  const digits = digitsOnly(value);
  // For NANP-style numbers, comparing the last 10 digits is typically safest
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function isAllowedSender(sender: string): boolean {
  if (!config.allowedPhone) return true;

  // Exact match first (covers email addresses / Apple IDs)
  if (sender === config.allowedPhone) return true;

  // If both look like phone numbers, compare normalized digits
  const senderDigits = comparablePhoneDigits(sender);
  const allowedDigits = comparablePhoneDigits(config.allowedPhone);
  if (senderDigits && allowedDigits && senderDigits === allowedDigits)
    return true;

  return false;
}

// ============================================
// URL DETECTION
// ============================================
const URL_REGEX = /https?:\/\/[^\s]+/gi;

function extractUrl(text: string): string | null {
  const matches = text.match(URL_REGEX);
  return matches ? matches[0] : null;
}

function isGreeting(text: string): boolean {
  const greetings = ["hi", "hello", "hey", "help", "start", "what", "who"];
  const lower = text.toLowerCase().trim();
  return greetings.some((g) => lower === g || lower.startsWith(g + " "));
}

function isStatsCommand(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return lower === "stats" || lower === "score" || lower === "status";
}

function isYesNoResponse(text: string): "yes" | "no" | null {
  const lower = text.toLowerCase().trim();
  if (
    ["yes", "y", "yeah", "yep", "yup", "bought it", "got it"].some(
      (w) => lower === w || lower.startsWith(w),
    )
  ) {
    return "yes";
  }
  if (
    ["no", "n", "nope", "nah", "passed", "skipped", "didn't"].some(
      (w) => lower === w || lower.startsWith(w),
    )
  ) {
    return "no";
  }
  return null;
}

// ============================================
// PRICE-BASED PURGATORY DURATION
// ============================================
function getPurgatoryHours(priceEstimate: number | undefined): number {
  // If env override is set to something small (for testing), use it
  if (config.purgatoryHours < 1) {
    return config.purgatoryHours;
  }

  const price = priceEstimate || 50;

  if (price < 25) return 6; // Cheap stuff: 6 hours
  if (price < 50) return 12; // Small purchases: 12 hours
  if (price < 100) return 24; // Medium: 24 hours (1 day)
  if (price < 250) return 36; // Larger: 36 hours (1.5 days)
  if (price < 500) return 48; // Big: 48 hours (2 days)
  return 72; // Major purchase: 72 hours (3 days)
}

function formatPurgatoryDuration(hours: number): string {
  if (hours < 1) return `${Math.round(hours * 60)} minutes`;
  if (hours < 24) return `${hours} hours`;
  const days = hours / 24;
  if (days === 1) return "1 day";
  if (Number.isInteger(days)) return `${days} days`;
  return `${hours} hours`;
}

// ============================================
// MAIN MESSAGE HANDLER (STATE MACHINE)
// ============================================
async function handleMessage(
  sdk: IMessageSDK,
  sender: string,
  text: string,
): Promise<void> {
  const trimmedText = text.trim();

  // Check for greeting/help
  if (isGreeting(trimmedText)) {
    await sdk.send(sender, FALLBACK_MESSAGES.greeting);
    return;
  }

  // Check for stats command
  if (isStatsCommand(trimmedText)) {
    const stats = await getUserStats(sender);
    await sdk.send(sender, generateStatsMessage(stats));
    return;
  }

  // Check for YES/NO response to outcome question
  const yesNo = isYesNoResponse(trimmedText);
  const awaitingItem = await findAwaitingOutcome(sender);

  if (awaitingItem && yesNo) {
    const purchased = yesNo === "yes";
    await updateItem(awaitingItem.id, {
      purchased,
      status: "RELEASED",
    });
    await sdk.send(
      sender,
      FALLBACK_MESSAGES.outcomeRecorded(
        purchased,
        awaitingItem.product_name || "item",
      ),
    );
    return;
  }

  // If awaiting outcome but got something else, remind them
  if (awaitingItem && !yesNo) {
    const url = extractUrl(trimmedText);
    if (!url) {
      await sdk.send(
        sender,
        FALLBACK_MESSAGES.awaitingOutcome(awaitingItem.product_name || "item"),
      );
      return;
    }
    // If they sent a new URL while awaiting, mark old one as not purchased and continue
    await updateItem(awaitingItem.id, { purchased: false, status: "RELEASED" });
  }

  // Check for active purgatory item
  const activeItem = await findActiveItem(sender);
  const url = extractUrl(trimmedText);

  // ========== STATE A: No active item + URL received ==========
  if (!activeItem && url) {
    console.log(`🆕 New item from ${sender}: ${url}`);

    // Generate the roast
    const roast = await generateRoast(url);
    console.log(`🔥 Roast: ${roast.roast_question}`);

    // Save to database with PENDING_DEFENSE status
    await createItem({
      phone_number: sender,
      product_url: url,
      product_name: roast.product_name,
      roast: roast.roast_question,
      status: "PENDING_DEFENSE",
      price_estimate: roast.price_estimate,
    });

    // Send the roast
    await sdk.send(sender, roast.roast_question);
    return;
  }

  // ========== STATE B: Pending defense - user is defending ==========
  if (activeItem?.status === "PENDING_DEFENSE") {
    console.log(`⚖️ Judging defense from ${sender}: "${trimmedText}"`);

    // Calculate price-based purgatory duration
    const purgatoryHours = getPurgatoryHours(
      activeItem.price_estimate ?? undefined,
    );
    const durationText = formatPurgatoryDuration(purgatoryHours);

    // Judge their defense
    const judgment = await judgeDefense(
      activeItem.product_name || "the item",
      trimmedText,
      durationText,
    );
    console.log(`📜 Verdict: ${judgment.message}`);

    // Calculate unlock time based on price
    const unlockTime = new Date();
    unlockTime.setTime(unlockTime.getTime() + purgatoryHours * 60 * 60 * 1000);

    // Update to LOCKED status
    await updateItem(activeItem.id, {
      defense: trimmedText,
      status: "LOCKED",
      unlock_time: unlockTime.toISOString(),
    });

    // Send the verdict
    await sdk.send(sender, judgment.message);
    return;
  }

  // ========== STATE C: Item already locked ==========
  if (activeItem?.status === "LOCKED") {
    const unlockTime = activeItem.unlock_time
      ? new Date(activeItem.unlock_time)
      : new Date();
    const message = FALLBACK_MESSAGES.alreadyLocked(
      activeItem.product_name || "your item",
      unlockTime,
    );
    await sdk.send(sender, message);
    return;
  }

  // ========== STATE D: No active item + No URL ==========
  // User texted something but it's not a URL
  if (!url) {
    await sdk.send(sender, FALLBACK_MESSAGES.noUrl);
    return;
  }
}

// ============================================
// MAIN ENTRY POINT
// ============================================
async function main(): Promise<void> {
  console.log("🚪 The Bouncer is starting up...\n");

  // Initialize services
  console.log("📦 Initializing services...");
  initDatabase();
  initLLM();

  // Initialize iMessage SDK
  const sdk = new IMessageSDK({ debug: config.debug });

  // Start the background scheduler for releases
  startScheduler(sdk);

  // Start watching for messages
  console.log("👂 Listening for messages...");
  if (config.allowedPhone) {
    console.log(`📱 Restricted to: ${config.allowedPhone}`);
  }
  console.log(`⏱️  Purgatory duration: ${config.purgatoryHours} hours\n`);

  await sdk.startWatching({
    onDirectMessage: async (msg) => {
      // Skip own messages (prevent loops)
      if (msg.isFromMe) return;

      // Skip reactions/tapbacks
      if (msg.isReaction) return;

      // Skip empty messages
      if (!msg.text || msg.text.trim() === "") return;

      // Skip if not from allowed number (when configured)
      if (!isAllowedSender(msg.sender)) {
        if (config.debug) {
          console.log(
            `⏭️  Ignored sender (ALLOWED_PHONE mismatch): sender=${msg.sender} allowed=${config.allowedPhone}`,
          );
        }
        return;
      }

      console.log(`📨 ${msg.sender}: ${msg.text}`);

      try {
        await handleMessage(sdk, msg.sender, msg.text);
      } catch (error) {
        console.error("❌ Error handling message:", error);
        await sdk.send(
          msg.sender,
          "Something broke on my end. Try again in a sec.",
        );
      }
    },

    onError: (error) => {
      console.error("❌ SDK Error:", error);
    },
  });
}

// ============================================
// GRACEFUL SHUTDOWN
// ============================================
process.on("SIGINT", async () => {
  console.log("\n👋 Shutting down The Bouncer...");
  stopScheduler();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\n👋 Shutting down The Bouncer...");
  stopScheduler();
  process.exit(0);
});

// Start the agent
main().catch((error) => {
  console.error("💥 Fatal error:", error);
  process.exit(1);
});

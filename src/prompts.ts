import OpenAI from 'openai'
import type { RoastResponse, JudgmentResponse, UserStats } from './types.js'

let grok: OpenAI | null = null
let useMockMode = false

export function initLLM(): void {
  const apiKey = process.env.XAI_API_KEY

  if (!apiKey || apiKey.trim() === '') {
    console.log('⚠️  No xAI API key found - using MOCK MODE (canned responses)')
    console.log('   Add XAI_API_KEY to .env for real AI roasts.\n')
    useMockMode = true
    return
  }

  grok = new OpenAI({ apiKey, baseURL: 'https://api.x.ai/v1' })
  console.log('✅ Grok AI connected')
}

function getLLM(): OpenAI {
  if (!grok) {
    throw new Error('LLM not initialized. Call initLLM() first.')
  }
  return grok
}

// ============================================
// PROMPT 1: THE ROASTER
// Extracts product info and generates a sarcastic challenge
// ============================================
const ROASTER_SYSTEM_PROMPT = `You are "The Bouncer" - a sarcastic but caring purchase accountability agent. Your job is to make people think twice about impulse buys.

When given a product URL, you will:
1. Identify what the product is (extract from URL context)
2. Estimate the price in USD (guess based on product type if not visible)
3. Generate ONE sharp, sarcastic question challenging why they need it NOW

Rules:
- Keep it to 1-2 sentences MAX
- Be witty, not mean. Think "best friend who roasts you" energy
- Focus on: Do they already own something similar? Is this a want vs need? Are they shopping emotionally?
- Never be actually hurtful - this is playful accountability

Respond in JSON format:
{
  "product_name": "Brief product description",
  "roast_question": "Your sarcastic challenge question",
  "price_estimate": 50
}

Examples of good roasts:
- "Another pair of running shoes? How's that marathon training going... since 2019?"
- "A $200 smart water bottle? Does your regular water bottle not hydrate you sarcastically enough?"
- "Third keyboard this year? Maybe the problem isn't the switches, bestie."`

// Mock roasts for testing without API key
const MOCK_ROASTS = [
  "Oh interesting, another thing you definitely need. When's the last time you used the last one you bought?",
  "Bold purchase. Does your savings account know about this?",
  "Let me guess - it was on sale so you're actually SAVING money, right?",
  "This screams '2am impulse buy' energy. Were you even wearing pants when you found this?",
  "Retail therapy hitting different today, huh?",
]

export async function generateRoast(productUrl: string): Promise<RoastResponse> {
  // Mock mode - return canned response
  if (useMockMode) {
    const randomRoast = MOCK_ROASTS[Math.floor(Math.random() * MOCK_ROASTS.length)]
    // Try to extract product name from URL
    const urlParts = productUrl.split('/').filter(p => p.length > 3)
    const guessedName = urlParts[urlParts.length - 1]?.replace(/[-_]/g, ' ').slice(0, 30) || 'this item'
    
    return {
      product_name: guessedName,
      roast_question: randomRoast,
      price_estimate: Math.floor(Math.random() * 200) + 20, // Random $20-220
    }
  }

  const completion = await getLLM().chat.completions.create({
    model: 'grok-3-mini',
    messages: [
      { role: 'system', content: ROASTER_SYSTEM_PROMPT },
      { role: 'user', content: `Product URL: ${productUrl}` }
    ],
    response_format: { type: 'json_object' },
    max_tokens: 200,
    temperature: 0.9, // Higher temp for more creative roasts
  })

  const content = completion.choices[0]?.message?.content || '{}'
  
  try {
    const parsed = JSON.parse(content)
    return {
      product_name: parsed.product_name || 'Unknown product',
      roast_question: parsed.roast_question || "So... do you actually need this, or are you just bored?",
      price_estimate: parsed.price_estimate || 50,
    }
  } catch {
    return {
      product_name: 'Unknown product',
      roast_question: "Interesting choice. But real talk - why do you need this right now?",
      price_estimate: 50,
    }
  }
}

// ============================================
// PROMPT 2: THE JUDGE
// Evaluates the user's defense and delivers the verdict
// ============================================
function getJudgeSystemPrompt(duration: string): string {
  return `You are "The Bouncer" delivering a verdict on someone's purchase defense.

Your job: Acknowledge their reasoning, but ALWAYS enforce the cooling period.

Rules:
- Start by acknowledging ONE good point from their defense (be genuine)
- Then pivot to why waiting is still the right call
- Keep it to 2-3 sentences MAX
- Tone: Firm but supportive, like a good accountability partner
- NEVER let them skip the wait. The lock duration is non-negotiable.
- The item will be locked for: ${duration}

Respond in JSON:
{
  "verdict": "locked",
  "message": "Your response including the lock duration (${duration})"
}

Examples (adjust duration as needed):
- "Valid point about the battery life - that IS a real upgrade. But if it's still calling your name in ${duration}, it was meant to be. Locked."
- "Look, I get it - that colorway IS fire. But impulse buys hit different at 2am. Sleep on it. Locked for ${duration}."
- "The sale ending is classic FOMO bait. Real deals come back. Locked for ${duration}."`
}

// Mock judgments for testing without API key
function getMockJudgment(duration: string): string {
  const templates = [
    `I hear you. But let's let this marinate for ${duration}. If you still want it then, it's yours. Locked.`,
    `Valid points. But the rule stands - sleep on it. Locked for ${duration}.`,
    `Okay okay, you make a case. But future you will thank present you for waiting. Locked for ${duration}.`,
    `Noted. Let's see if this energy is still there in ${duration}. Locked.`,
    `Fair enough. But impulse buys don't get a pass. Check back in ${duration}.`,
  ]
  return templates[Math.floor(Math.random() * templates.length)]
}

export async function judgeDefense(productName: string, defense: string, duration: string = '24 hours'): Promise<JudgmentResponse> {
  // Mock mode - return canned response
  if (useMockMode) {
    return {
      verdict: 'locked',
      message: getMockJudgment(duration)
    }
  }

  const completion = await getLLM().chat.completions.create({
    model: 'grok-3-mini',
    messages: [
      { role: 'system', content: getJudgeSystemPrompt(duration) },
      { role: 'user', content: `Product: ${productName}\n\nTheir defense: "${defense}"` }
    ],
    response_format: { type: 'json_object' },
    max_tokens: 200,
    temperature: 0.7,
  })

  const content = completion.choices[0]?.message?.content || '{}'
  
  try {
    const parsed = JSON.parse(content)
    return {
      verdict: 'locked',
      message: parsed.message || `I hear you. But let's let this marinate for ${duration}. Locked.`
    }
  } catch {
    return {
      verdict: 'locked',
      message: `Noted. But the rule stands - ${duration}. If you still want it after, it's all yours.`
    }
  }
}

// ============================================
// RELEASE MESSAGE GENERATOR
// Creates the message sent when purgatory ends
// ============================================
export function generateReleaseMessage(productName: string, productUrl: string): string {
  const messages = [
    `⏰ Purgatory's over! Still want that ${productName}?\n\n${productUrl}\n\nReply YES if you bought it, or NO if you passed. I'm keeping score.`,
    `24 hours up. The ${productName} awaits.\n\n${productUrl}\n\nDid you end up buying it? Reply YES or NO.`,
    `🔓 Released: ${productName}\n\n${productUrl}\n\nSo... did you get it? YES or NO?`,
  ]
  
  return messages[Math.floor(Math.random() * messages.length)]
}

// ============================================
// STATS MESSAGE GENERATOR
// Shows user their impulse buy stats
// ============================================
export function generateStatsMessage(stats: UserStats): string {
  if (stats.total_items === 0) {
    return "📊 No stats yet! Send me a product link to start tracking your impulse buys."
  }

  const savedAmount = stats.estimated_saved > 0 ? `$${stats.estimated_saved.toLocaleString()}` : '$0'
  const passRate = stats.items_not_purchased > 0 
    ? Math.round((stats.items_not_purchased / (stats.items_not_purchased + stats.purchased_anyway)) * 100)
    : 0

  let message = `📊 Your Impulse Control Stats:\n\n`
  
  // Streak section (if they have one)
  if (stats.current_streak > 0) {
    message += `🔥 Current streak: ${stats.current_streak} item${stats.current_streak !== 1 ? 's' : ''} passed`
    if (stats.current_streak >= 5) message += ' — On fire!'
    else if (stats.current_streak >= 3) message += ' — Nice!'
    message += '\n'
  }
  if (stats.best_streak > stats.current_streak && stats.best_streak > 1) {
    message += `🏆 Best streak: ${stats.best_streak} items\n`
  }
  
  // This week section
  if (stats.this_week_passed > 0) {
    message += `\n📅 This week:\n`
    message += `   • Passed on ${stats.this_week_passed} item${stats.this_week_passed !== 1 ? 's' : ''}\n`
    if (stats.this_week_saved > 0) {
      message += `   • Saved $${stats.this_week_saved.toLocaleString()}\n`
    }
  }
  
  // All-time section
  message += `\n📈 All time:\n`
  message += `   • Items in purgatory: ${stats.total_items}\n`
  message += `   • Passed on: ${stats.items_not_purchased}\n`
  message += `   • Total saved: ${savedAmount}\n`
  
  if (stats.purchased_anyway > 0) {
    message += `   • Bought anyway: ${stats.purchased_anyway}\n`
  }
  
  if (passRate > 0) {
    message += `\n💪 Pass rate: ${passRate}%`
    if (passRate >= 80) {
      message += " — Legendary discipline!"
    } else if (passRate >= 70) {
      message += " — You're crushing it!"
    } else if (passRate >= 50) {
      message += " — Not bad, keep it up!"
    } else {
      message += " — Room for improvement 😅"
    }
  }

  return message
}

// ============================================
// FALLBACK MESSAGES
// For when users text without a URL
// ============================================
export const FALLBACK_MESSAGES = {
  noUrl: "👋 Send me a link to something you're about to impulse buy, and I'll make you think twice.\n\nOr text STATS to see how much you've saved.",
  
  alreadyPending: (productName: string) => 
    `Hold up - you still haven't defended why you need that ${productName}. Make your case.`,
  
  alreadyLocked: (productName: string, unlockTime: Date) => {
    const hours = Math.ceil((unlockTime.getTime() - Date.now()) / (1000 * 60 * 60))
    const mins = Math.ceil((unlockTime.getTime() - Date.now()) / (1000 * 60))
    if (hours < 1) {
      return `That ${productName} is still locked. ${mins} minute${mins !== 1 ? 's' : ''} to go. Almost there!`
    }
    return `That ${productName} is still locked. ${hours} hour${hours !== 1 ? 's' : ''} to go. Patience.`
  },
  
  greeting: "I'm The Bouncer 🚪\n\nText me a product link before you buy it — I'll roast you, make you defend yourself, then lock it for 24 hours.\n\nStill want it after? It's yours.\n\nText STATS to see your impulse control score.",
  
  outcomeRecorded: (purchased: boolean, productName: string) => 
    purchased 
      ? `Got it — you bought the ${productName}. No judgment (okay, a little). I'll track it.`
      : `Nice! You passed on the ${productName}. 💪 That's the discipline I like to see.`,
  
  awaitingOutcome: (productName: string) =>
    `I asked if you bought the ${productName} — reply YES or NO so I can track your stats!`,
}

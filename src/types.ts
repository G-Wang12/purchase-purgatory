// Purgatory item statuses
export type PurgatoryStatus = 'PENDING_DEFENSE' | 'LOCKED' | 'RELEASED' | 'AWAITING_OUTCOME'

// Database row type
export interface PurgatoryItem {
  id: string
  phone_number: string
  product_url: string
  product_name: string | null
  defense: string | null
  roast: string | null
  status: PurgatoryStatus
  unlock_time: string | null
  price_estimate: number | null  // Estimated price for stats
  purchased: boolean | null      // Did they actually buy it?
  created_at: string
  updated_at: string
}

// Insert type (without auto-generated fields)
export interface PurgatoryItemInsert {
  phone_number: string
  product_url: string
  product_name?: string
  roast?: string
  status: PurgatoryStatus
  price_estimate?: number
}

// Update type
export interface PurgatoryItemUpdate {
  product_name?: string
  defense?: string
  roast?: string
  status?: PurgatoryStatus
  unlock_time?: string
  purchased?: boolean
}

// LLM response types
export interface RoastResponse {
  product_name: string
  roast_question: string
  price_estimate?: number
}

export interface JudgmentResponse {
  verdict: 'locked' | 'rejected'
  message: string
}

// User stats
export interface UserStats {
  total_items: number
  items_not_purchased: number
  estimated_saved: number
  purchased_anyway: number
  current_streak: number          // Current streak of items passed
  best_streak: number             // Best ever streak
  this_week_saved: number         // Amount saved this week
  this_week_passed: number        // Items passed this week
}

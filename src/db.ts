import { createClient, SupabaseClient } from '@supabase/supabase-js'
import type { PurgatoryItem, PurgatoryItemInsert, PurgatoryItemUpdate, PurgatoryStatus, UserStats } from './types.js'

let supabase: SupabaseClient | null = null
let useLocalMode = false

// In-memory storage for local/demo mode
const localStore: Map<string, PurgatoryItem> = new Map()

export function initDatabase(): void {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY

  if (!url || !key) {
    console.log('⚠️  No Supabase credentials found - using LOCAL MODE (in-memory storage)')
    console.log('   Data will be lost when the app restarts.\n')
    useLocalMode = true
    return
  }

  supabase = createClient(url, key)
  console.log('✅ Connected to Supabase')
}

function getDb(): SupabaseClient {
  if (!supabase) {
    throw new Error('Database not initialized. Call initDatabase() first.')
  }
  return supabase
}

// ============================================
// LOCAL MODE IMPLEMENTATIONS
// ============================================

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0
    const v = c === 'x' ? r : (r & 0x3 | 0x8)
    return v.toString(16)
  })
}

async function localFindActiveItem(phoneNumber: string): Promise<PurgatoryItem | null> {
  for (const item of localStore.values()) {
    if (item.phone_number === phoneNumber && 
        (item.status === 'PENDING_DEFENSE' || item.status === 'LOCKED')) {
      return item
    }
  }
  return null
}

async function localCreateItem(item: PurgatoryItemInsert): Promise<PurgatoryItem> {
  const newItem: PurgatoryItem = {
    id: generateUUID(),
    phone_number: item.phone_number,
    product_url: item.product_url,
    product_name: item.product_name || null,
    defense: null,
    roast: item.roast || null,
    status: item.status,
    unlock_time: null,
    price_estimate: item.price_estimate || null,
    purchased: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  localStore.set(newItem.id, newItem)
  return newItem
}

async function localUpdateItem(id: string, updates: PurgatoryItemUpdate): Promise<PurgatoryItem> {
  const item = localStore.get(id)
  if (!item) throw new Error(`Item ${id} not found`)
  
  const updated = { ...item, ...updates, updated_at: new Date().toISOString() }
  localStore.set(id, updated)
  return updated
}

async function localFindItemsToRelease(): Promise<PurgatoryItem[]> {
  const now = new Date()
  const items: PurgatoryItem[] = []
  
  for (const item of localStore.values()) {
    if (item.status === 'LOCKED' && item.unlock_time) {
      const unlockTime = new Date(item.unlock_time)
      if (unlockTime <= now) {
        items.push(item)
      }
    }
  }
  return items
}

// ============================================
// PUBLIC API (switches between local and Supabase)
// ============================================

// Find active purgatory item for a phone number (PENDING_DEFENSE or LOCKED)
export async function findActiveItem(phoneNumber: string): Promise<PurgatoryItem | null> {
  if (useLocalMode) return localFindActiveItem(phoneNumber)

  const { data, error } = await getDb()
    .from('purgatory_items')
    .select('*')
    .eq('phone_number', phoneNumber)
    .in('status', ['PENDING_DEFENSE', 'LOCKED'])
    .order('created_at', { ascending: false })
    .limit(1)
    .single()

  if (error && error.code !== 'PGRST116') { // PGRST116 = no rows
    console.error('Error finding active item:', error)
    throw error
  }

  return data as PurgatoryItem | null
}

// Create new purgatory item
export async function createItem(item: PurgatoryItemInsert): Promise<PurgatoryItem> {
  if (useLocalMode) return localCreateItem(item)

  const { data, error } = await getDb()
    .from('purgatory_items')
    .insert(item)
    .select()
    .single()

  if (error) {
    console.error('Error creating item:', error)
    throw error
  }

  return data as PurgatoryItem
}

// Update purgatory item
export async function updateItem(id: string, updates: PurgatoryItemUpdate): Promise<PurgatoryItem> {
  if (useLocalMode) return localUpdateItem(id, updates)

  const { data, error } = await getDb()
    .from('purgatory_items')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()

  if (error) {
    console.error('Error updating item:', error)
    throw error
  }

  return data as PurgatoryItem
}

// Find all items ready to be released (locked and past unlock time)
export async function findItemsToRelease(): Promise<PurgatoryItem[]> {
  if (useLocalMode) return localFindItemsToRelease()

  const now = new Date().toISOString()

  const { data, error } = await getDb()
    .from('purgatory_items')
    .select('*')
    .eq('status', 'LOCKED')
    .lte('unlock_time', now)

  if (error) {
    console.error('Error finding items to release:', error)
    throw error
  }

  return (data || []) as PurgatoryItem[]
}

// Mark item as released
export async function releaseItem(id: string): Promise<void> {
  await updateItem(id, { status: 'RELEASED' })
}

// Get user's purgatory history
export async function getUserHistory(phoneNumber: string, limit = 10): Promise<PurgatoryItem[]> {
  if (useLocalMode) {
    return Array.from(localStore.values())
      .filter(item => item.phone_number === phoneNumber)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit)
  }

  const { data, error } = await getDb()
    .from('purgatory_items')
    .select('*')
    .eq('phone_number', phoneNumber)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    console.error('Error getting user history:', error)
    throw error
  }

  return (data || []) as PurgatoryItem[]
}

// Find item awaiting outcome response (after release)
export async function findAwaitingOutcome(phoneNumber: string): Promise<PurgatoryItem | null> {
  if (useLocalMode) {
    for (const item of localStore.values()) {
      if (item.phone_number === phoneNumber && item.status === 'AWAITING_OUTCOME') {
        return item
      }
    }
    return null
  }

  const { data, error } = await getDb()
    .from('purgatory_items')
    .select('*')
    .eq('phone_number', phoneNumber)
    .eq('status', 'AWAITING_OUTCOME')
    .order('created_at', { ascending: false })
    .limit(1)
    .single()

  if (error && error.code !== 'PGRST116') {
    console.error('Error finding awaiting outcome:', error)
    throw error
  }

  return data as PurgatoryItem | null
}

// Helper to calculate streaks
function calculateStreaks(items: PurgatoryItem[]): { current: number; best: number } {
  // Sort by created_at descending (newest first)
  const sorted = items
    .filter(i => i.status === 'RELEASED' && i.purchased !== null)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  
  let currentStreak = 0
  let bestStreak = 0
  let tempStreak = 0
  
  for (const item of sorted) {
    if (item.purchased === false) {
      tempStreak++
      if (currentStreak === 0 || currentStreak === tempStreak - 1) {
        currentStreak = tempStreak
      }
      bestStreak = Math.max(bestStreak, tempStreak)
    } else {
      // Purchased - reset current streak if we were counting
      if (tempStreak === currentStreak) {
        currentStreak = tempStreak // Keep current if it was building
      }
      tempStreak = 0
      // Only reset current streak if we haven't started counting yet
      if (currentStreak === 0) currentStreak = 0
    }
  }
  
  // Recalculate current streak (count from most recent)
  currentStreak = 0
  for (const item of sorted) {
    if (item.purchased === false) {
      currentStreak++
    } else {
      break // Stop at first purchase
    }
  }
  
  return { current: currentStreak, best: bestStreak }
}

// Helper to get this week's stats
function getThisWeekStats(items: PurgatoryItem[]): { saved: number; passed: number } {
  const oneWeekAgo = new Date()
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 7)
  
  const thisWeek = items.filter(i => 
    new Date(i.created_at) >= oneWeekAgo && 
    i.purchased === false
  )
  
  return {
    saved: thisWeek.reduce((sum, i) => sum + (i.price_estimate || 0), 0),
    passed: thisWeek.length,
  }
}

// Get user stats (items saved, money saved, streaks, etc.)
export async function getUserStats(phoneNumber: string): Promise<UserStats> {
  if (useLocalMode) {
    const items = Array.from(localStore.values()).filter(item => item.phone_number === phoneNumber)
    const released = items.filter(i => i.status === 'RELEASED' || i.status === 'AWAITING_OUTCOME')
    const notPurchased = released.filter(i => i.purchased === false)
    const purchased = released.filter(i => i.purchased === true)
    const streaks = calculateStreaks(items)
    const weekly = getThisWeekStats(items)
    
    return {
      total_items: items.length,
      items_not_purchased: notPurchased.length,
      estimated_saved: notPurchased.reduce((sum, i) => sum + (i.price_estimate || 0), 0),
      purchased_anyway: purchased.length,
      current_streak: streaks.current,
      best_streak: streaks.best,
      this_week_saved: weekly.saved,
      this_week_passed: weekly.passed,
    }
  }

  const { data, error } = await getDb()
    .from('purgatory_items')
    .select('*')
    .eq('phone_number', phoneNumber)

  if (error) {
    console.error('Error getting user stats:', error)
    throw error
  }

  const items = (data || []) as PurgatoryItem[]
  const released = items.filter(i => i.status === 'RELEASED' || i.status === 'AWAITING_OUTCOME')
  const notPurchased = released.filter(i => i.purchased === false)
  const purchased = released.filter(i => i.purchased === true)
  const streaks = calculateStreaks(items)
  const weekly = getThisWeekStats(items)

  return {
    total_items: items.length,
    items_not_purchased: notPurchased.length,
    estimated_saved: notPurchased.reduce((sum, i) => sum + (i.price_estimate || 0), 0),
    purchased_anyway: purchased.length,
    current_streak: streaks.current,
    best_streak: streaks.best,
    this_week_saved: weekly.saved,
    this_week_passed: weekly.passed,
  }
}

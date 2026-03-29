-- ============================================
-- THE BOUNCER - Supabase Schema
-- Run this in Supabase SQL Editor
-- ============================================

-- Create enum for purgatory status
CREATE TYPE purgatory_status AS ENUM ('PENDING_DEFENSE', 'LOCKED', 'RELEASED', 'AWAITING_OUTCOME');

-- Create the main table
CREATE TABLE purgatory_items (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    phone_number TEXT NOT NULL,
    product_url TEXT NOT NULL,
    product_name TEXT,
    defense TEXT,
    roast TEXT,
    status purgatory_status NOT NULL DEFAULT 'PENDING_DEFENSE',
    unlock_time TIMESTAMPTZ,
    price_estimate DECIMAL(10,2),  -- Estimated price for stats tracking
    purchased BOOLEAN,              -- Did they end up buying it?
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for quick lookups by phone number and status
CREATE INDEX idx_purgatory_phone_status ON purgatory_items(phone_number, status);

-- Index for the scheduler to find items ready to release
CREATE INDEX idx_purgatory_unlock ON purgatory_items(status, unlock_time) 
    WHERE status = 'LOCKED';

-- Index for awaiting outcome items
CREATE INDEX idx_purgatory_awaiting ON purgatory_items(phone_number, status)
    WHERE status = 'AWAITING_OUTCOME';

-- Enable Row Level Security (optional but recommended)
ALTER TABLE purgatory_items ENABLE ROW LEVEL SECURITY;

-- Policy to allow all operations (adjust for your security needs)
CREATE POLICY "Allow all operations" ON purgatory_items
    FOR ALL
    USING (true)
    WITH CHECK (true);

-- ============================================
-- Optional: View for monitoring
-- ============================================
CREATE VIEW purgatory_dashboard AS
SELECT 
    phone_number,
    product_name,
    status,
    unlock_time,
    price_estimate,
    purchased,
    CASE 
        WHEN status = 'LOCKED' AND unlock_time > NOW() 
        THEN EXTRACT(EPOCH FROM (unlock_time - NOW())) / 3600
        ELSE 0 
    END AS hours_remaining,
    created_at
FROM purgatory_items
ORDER BY created_at DESC;

-- ============================================
-- Stats view per user
-- ============================================
CREATE VIEW user_stats AS
SELECT 
    phone_number,
    COUNT(*) as total_items,
    COUNT(*) FILTER (WHERE purchased = false) as items_not_purchased,
    COALESCE(SUM(price_estimate) FILTER (WHERE purchased = false), 0) as estimated_saved,
    COUNT(*) FILTER (WHERE purchased = true) as purchased_anyway
FROM purgatory_items
WHERE status IN ('RELEASED', 'AWAITING_OUTCOME')
GROUP BY phone_number;

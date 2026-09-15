-- Add selection column to handicap_picks for double chance bets
ALTER TABLE handicap_picks 
ADD COLUMN IF NOT EXISTS selection TEXT;

-- Update existing rows to have empty selection (if any exist)
UPDATE handicap_picks 
SET selection = '' 
WHERE selection IS NULL;

-- Make selection NOT NULL after populating existing rows
ALTER TABLE handicap_picks 
ALTER COLUMN selection SET NOT NULL;

-- Update comment
COMMENT ON COLUMN handicap_picks.selection IS 'Double chance selection (e.g., "Real Madrid or Draw")';

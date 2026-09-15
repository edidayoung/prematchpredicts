-- Create handicap accumulators table
CREATE TABLE IF NOT EXISTS handicap_accumulators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_date DATE NOT NULL UNIQUE,
  combined_odds DECIMAL(10, 2) NOT NULL,
  stake DECIMAL(10, 2) NOT NULL DEFAULT 1000,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost')),
  profit DECIMAL(10, 2) DEFAULT 0,
  settled_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Create handicap picks table (individual games in accumulator)
CREATE TABLE IF NOT EXISTS handicap_picks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accumulator_id UUID NOT NULL REFERENCES handicap_accumulators(id) ON DELETE CASCADE,
  sport_key TEXT NOT NULL,
  sport_title TEXT NOT NULL,
  event_id TEXT NOT NULL,
  home_team TEXT NOT NULL,
  away_team TEXT NOT NULL,
  commence_time TIMESTAMP WITH TIME ZONE NOT NULL,
  selection TEXT NOT NULL, -- e.g., "Real Madrid or Draw", "Manchester City or Draw"
  handicap DECIMAL(10, 1) DEFAULT 0, -- Kept for compatibility, not used for double chance
  odds DECIMAL(10, 2) NOT NULL,
  bookmaker TEXT NOT NULL,
  confidence INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost', 'void')),
  final_score TEXT,
  settled_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_handicap_accumulators_date ON handicap_accumulators(pick_date DESC);
CREATE INDEX IF NOT EXISTS idx_handicap_accumulators_status ON handicap_accumulators(status);
CREATE INDEX IF NOT EXISTS idx_handicap_picks_accumulator ON handicap_picks(accumulator_id);
CREATE INDEX IF NOT EXISTS idx_handicap_picks_status ON handicap_picks(status);

-- Enable RLS (Row Level Security)
ALTER TABLE handicap_accumulators ENABLE ROW LEVEL SECURITY;
ALTER TABLE handicap_picks ENABLE ROW LEVEL SECURITY;

-- Create policies (allow all for now - adjust based on your auth setup)
CREATE POLICY "Allow all operations on handicap_accumulators" ON handicap_accumulators FOR ALL USING (true);
CREATE POLICY "Allow all operations on handicap_picks" ON handicap_picks FOR ALL USING (true);

-- Add comments
COMMENT ON TABLE handicap_accumulators IS 'Daily double chance accumulator bets (2 games combined)';
COMMENT ON TABLE handicap_picks IS 'Individual double chance picks within an accumulator';
COMMENT ON COLUMN handicap_picks.selection IS 'Double chance selection (e.g., "Real Madrid or Draw")';

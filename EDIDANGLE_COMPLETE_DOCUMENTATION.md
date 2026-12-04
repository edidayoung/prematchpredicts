# EDIDANGLE SYSTEM - COMPLETE TECHNICAL DOCUMENTATION

**Last Updated:** January 12, 2026  
**Status:** Fully Operational in Production  
**Version:** 2.0 (with Turtle Mode & Multi-Level Support)

---

## TABLE OF CONTENTS

1. [What is Edidangle?](#what-is-edidangle)
2. [Core Concept](#core-concept)
3. [Database Schema](#database-schema)
4. [Level Systems](#level-systems)
5. [Business Logic](#business-logic)
6. [User Interface](#user-interface)
7. [ROI Projections](#roi-projections)
8. [Simulator Feature](#simulator-feature)
9. [API Endpoints](#api-endpoints)
10. [Auto-Application System](#auto-application-system)
11. [Complete User Journey](#complete-user-journey)
12. [Technical Implementation Details](#technical-implementation-details)

---

## WHAT IS EDIDANGLE?

Edidangle is a **progressive staking strategy tracker** that automatically applies to all settled daily picks on the platform. It's a bankroll management system that:

- Doubles stakes progressively through 6-10 levels after each loss
- Resets to Level 1 after each win
- Stays at the same level after void/push results
- Tracks multiple independent trackers simultaneously
- Provides two modes: Normal (aggressive) and Turtle (conservative)

**Core Philosophy:**  
"Win once to recover all previous losses plus profit."

---

## CORE CONCEPT

### The Staking Progression

When you create an Edidangle tracker, you specify:
1. **Starting Bankroll** (e.g., ₦10,000)
2. **Mode** (Normal 🔥 or Turtle 🐢)
3. **Maximum Levels** (6-10 depending on mode)

The system calculates your **base stake** automatically:
```
Base Stake = Starting Bankroll / Sum of all level multipliers
```

**Example (Normal Mode, 6 Levels):**
- Starting Bankroll: ₦10,000
- Multiplier sum: 1 + 3 + 7 + 15 + 31 + 63 = 120
- Base Stake: ₦10,000 / 120 = ₦83

### Betting Flow

**Scenario 1: Win at Level 1**
- Stake: ₦83 at odds 2.05
- Profit: ₦83 × (2.05 - 1) = ₦87
- Result: Bankroll increases, **reset to Level 1**

**Scenario 2: Loss at Level 1**
- Stake: ₦83
- Profit: -₦83
- Result: Bankroll decreases, **advance to Level 2**

**Scenario 3: Void/Push at Level 3**
- Stake: ₦581 (returned)
- Profit: ₦0
- Result: Bankroll unchanged, **stay at Level 3**

### Why It Works

The progressive doubling ensures that:
1. **One win recovers ALL previous losses** (from that cycle)
2. **Each win generates profit** based on actual odds (not flat 2.0)
3. **Maximum risk is capped** at the highest level
4. **Void bets don't penalize you** (fair handling)

---

## DATABASE SCHEMA

### Table: `edidangle_trackers`

**Purpose:** Stores tracker configurations and current state

```sql
CREATE TABLE edidangle_trackers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,                    -- User-friendly name
  starting_bankroll NUMERIC NOT NULL,    -- Locked at creation
  current_bankroll NUMERIC NOT NULL,     -- Live balance
  base_stake NUMERIC NOT NULL,           -- Level 1 stake amount
  current_level INTEGER NOT NULL DEFAULT 1,  -- Current position (1-10)
  max_level INTEGER NOT NULL DEFAULT 6,  -- Maximum allowed level
  mode TEXT DEFAULT 'normal',            -- 'normal' or 'turtle'
  total_bets INTEGER DEFAULT 0,          -- Total bets placed
  wins INTEGER DEFAULT 0,                -- Winning bets
  losses INTEGER DEFAULT 0,              -- Losing bets
  voids INTEGER DEFAULT 0,               -- Void/push bets
  total_profit NUMERIC DEFAULT 0,        -- Cumulative profit/loss
  is_active BOOLEAN DEFAULT TRUE,        -- Tracks new picks when true
  created_at TIMESTAMPTZ DEFAULT NOW(),
  locked_at TIMESTAMPTZ DEFAULT NOW()    -- When tracker was locked/created
);
```

**Key Fields:**
- `starting_bankroll` - Never changes (shows original investment)
- `current_bankroll` - Updates after each bet
- `current_level` - Advances on loss, resets on win
- `max_level` - Safety cap (can't go higher)
- `mode` - Determines multiplier sequence
- `is_active` - If false, tracker stops tracking new picks

### Table: `edidangle_bets`

**Purpose:** Records each individual bet applied to a tracker

```sql
CREATE TABLE edidangle_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tracker_id UUID NOT NULL REFERENCES edidangle_trackers(id) ON DELETE CASCADE,
  pick_id UUID NOT NULL REFERENCES daily_picks(id) ON DELETE CASCADE,
  level INTEGER NOT NULL,                -- Level at time of bet
  stake NUMERIC NOT NULL,                -- Amount wagered
  result TEXT NOT NULL,                  -- 'won', 'lost', 'void'
  profit NUMERIC NOT NULL,               -- Positive or negative
  bankroll_before NUMERIC NOT NULL,      -- Snapshot before bet
  bankroll_after NUMERIC NOT NULL,       -- Snapshot after bet
  created_at TIMESTAMPTZ DEFAULT NOW(),
  settled_at TIMESTAMPTZ                 -- When pick was settled
);

CREATE INDEX idx_edidangle_bets_tracker ON edidangle_bets(tracker_id);
CREATE INDEX idx_edidangle_bets_pick ON edidangle_bets(pick_id);
```

**Relationship:**
- Each bet belongs to ONE tracker (`tracker_id`)
- Each bet references ONE daily pick (`pick_id`)
- Multiple trackers can bet on the same pick simultaneously
- Complete audit trail preserved forever

---

## LEVEL SYSTEMS

Edidangle supports **two modes** with different risk profiles:

### 1. NORMAL MODE 🔥 (Aggressive)

**Available Levels:** 6, 7, or 8

**6 Levels (Default):**
```
Level 1: 1×   base stake
Level 2: 3×   base stake
Level 3: 7×   base stake
Level 4: 15×  base stake
Level 5: 31×  base stake
Level 6: 63×  base stake
```

**7 Levels:**
```
Level 1-6: Same as 6 levels
Level 7: 127× base stake
```

**8 Levels:**
```
Level 1-7: Same as 7 levels
Level 8: 255× base stake
```

**Characteristics:**
- Doubles aggressively (exponential growth)
- Higher profit potential per win
- Requires larger bankroll
- Best for confident bettors
- Risky if you hit high levels

**Example Stakes (₦100 base):**
- L1: ₦100
- L2: ₦300
- L3: ₦700
- L4: ₦1,500
- L5: ₦3,100
- L6: ₦6,300

### 2. TURTLE MODE 🐢 (Conservative)

**Available Levels:** 8, 9, or 10

**8 Levels (Default):**
```
Level 1: 1×    base stake
Level 2: 1.5×  base stake
Level 3: 2.5×  base stake
Level 4: 4×    base stake
Level 5: 6×    base stake
Level 6: 9×    base stake
Level 7: 13×   base stake
Level 8: 18×   base stake
```

**9 Levels:**
```
Level 1-8: Same as 8 levels
Level 9: 25× base stake
```

**10 Levels:**
```
Level 1-9: Same as 9 levels
Level 10: 35× base stake
```

**Characteristics:**
- Smooth progression (fractional increases)
- Lower risk per level
- More levels = more runway
- Requires smaller starting bankroll
- Better for cautious bettors
- Much safer long-term

**Example Stakes (₦100 base):**
- L1: ₦100
- L2: ₦150
- L3: ₦250
- L4: ₦400
- L5: ₦600
- L6: ₦900
- L7: ₦1,300
- L8: ₦1,800

### Mode Comparison Table

| Feature | Normal Mode 🔥 | Turtle Mode 🐢 |
|---------|---------------|---------------|
| **Levels** | 6-8 | 8-10 |
| **Progression** | Exponential | Gradual |
| **Risk** | High | Low |
| **Bankroll Required** | Higher | Lower |
| **Recovery Speed** | Faster | Slower |
| **Max Stake (6/8 levels)** | 63× base | 18× base |
| **Best For** | Aggressive bettors | Conservative bettors |
| **Volatility** | High | Low |
| **Profit Per Win** | Higher | Moderate |

---

## BUSINESS LOGIC

### Core Function: `calculateLevelStake()`

**Location:** `src/lib/edidangle.functions.ts`

```typescript
export function calculateLevelStake(
  baseStake: number, 
  level: number, 
  mode: "normal" | "turtle" = "normal", 
  maxLevel: number = 6
): number {
  const multipliers = mode === "normal" 
    ? LEVEL_MULTIPLIERS.normal[maxLevel as 6 | 7 | 8]
    : LEVEL_MULTIPLIERS.turtle[maxLevel as 8 | 9 | 10];
  
  if (!multipliers) {
    throw new Error(`Invalid maxLevel ${maxLevel} for ${mode} mode`);
  }
  
  if (level < 1 || level > maxLevel) {
    throw new Error(`Level must be between 1 and ${maxLevel}`);
  }
  
  return Math.round(baseStake * multipliers[level - 1]!);
}
```

**Usage:**
```typescript
// Normal Mode, Level 3, ₦100 base
calculateLevelStake(100, 3, "normal", 6) → ₦700

// Turtle Mode, Level 5, ₦100 base
calculateLevelStake(100, 5, "turtle", 8) → ₦600
```

### Bet Application Logic

**Function:** `applyEdidangleBet()`

**Trigger:** Automatically called when ANY daily pick is settled

**Process:**

1. **Fetch All Active Trackers**
   ```typescript
   const { data: trackers } = await supabase
     .from("edidangle_trackers")
     .select("*")
     .eq("is_active", true);
   ```

2. **For Each Tracker:**

   a. **Calculate Current Stake**
   ```typescript
   const currentStake = calculateLevelStake(
     tracker.base_stake, 
     tracker.current_level, 
     tracker.mode, 
     tracker.max_level
   );
   ```

   b. **Determine Result**
   ```typescript
   if (pickStatus === "won") {
     profit = currentStake × (pickOdds - 1);
     newBankroll = currentBankroll + profit;
     newLevel = 1; // Reset to Level 1
   }
   else if (pickStatus === "lost") {
     profit = -currentStake;
     newBankroll = currentBankroll - currentStake;
     newLevel = Math.min(currentLevel + 1, maxLevel); // Advance
   }
   else if (pickStatus === "void" || pickStatus === "push") {
     profit = 0;
     newBankroll = currentBankroll; // No change
     newLevel = currentLevel; // Stay at same level
   }
   ```

   c. **Record the Bet**
   ```typescript
   await supabase.from("edidangle_bets").insert({
     tracker_id: tracker.id,
     pick_id: pickId,
     level: tracker.current_level,
     stake: currentStake,
     result: pickStatus === "void" || pickStatus === "push" ? "void" : pickStatus,
     profit,
     bankroll_before: tracker.current_bankroll,
     bankroll_after: newBankroll,
     settled_at: new Date().toISOString(),
   });
   ```

   d. **Update Tracker**
   ```typescript
   await supabase.from("edidangle_trackers").update({
     current_bankroll: newBankroll,
     current_level: newLevel,
     total_bets: tracker.total_bets + 1,
     wins: pickStatus === "won" ? tracker.wins + 1 : tracker.wins,
     losses: pickStatus === "lost" ? tracker.losses + 1 : tracker.losses,
     voids: (pickStatus === "void" || pickStatus === "push") ? tracker.voids + 1 : tracker.voids,
     total_profit: tracker.total_profit + profit,
   }).eq("id", tracker.id);
   ```

3. **Return Success**
   ```typescript
   return { applied: trackers.length };
   ```

---

## USER INTERFACE

### Page 1: Tracker List (`/dashboard/edidangle`)

**Purpose:** View all trackers and create new ones

**Features:**
- Grid of all trackers (active and inactive)
- Create new tracker dialog
- Simulator access button

**Tracker Card Shows:**
- Tracker name + mode emoji (🔥 or 🐢)
- Current bankroll
- Total profit (green/red)
- Current level badge
- Win-Loss-Void record
- Win rate percentage
- ROI percentage
- Status (Active/Inactive)
- Click to view details

**Create Tracker Dialog:**

**Step 1: Choose Mode**
- Normal Mode 🔥: Aggressive doubling
- Turtle Mode 🐢: Smooth progression

**Step 2: Choose Levels**
- Normal: 6, 7, or 8 levels
- Turtle: 8, 9, or 10 levels

**Step 3: Enter Details**
- Tracker name (e.g., "Main Strategy")
- Starting bankroll (e.g., ₦10,000)

**Live Preview:**
Shows all level stakes based on input:
```
Level 1: ₦83
Level 2: ₦249
Level 3: ₦581
...
```

**Validation:**
- Name required
- Bankroll must be ≥ minimum for selected levels
- Base stake must be ≥ ₦100
- Shows minimum bankroll requirement dynamically

### Page 2: Tracker Details (`/dashboard/edidangle/$trackerId`)

**Purpose:** Deep dive into one specific tracker

**Sections:**

#### 1. Stats Cards (4 columns on desktop, 2 on mobile)

**Card A: Current Bankroll**
```
Current Bankroll: ₦12,500
Started with ₦10,000
```

**Card B: Total Profit**
```
+₦2,500 (green)
ROI: 25.0%
```

**Card C: Current Level**
```
Level 3
Next stake: ₦581
```

**Card D: Win Rate**
```
60%
15W-10L-2V
```

#### 2. ROI Projection Card

**Purpose:** Shows expected returns based on historical performance

**Features:**
- Toggle between 14, 30, 90, 183 days
- Uses ACTUAL historical average stake (not theoretical)
- Shows:
  - Expected Bets (1 per day)
  - Expected Bankroll
  - Expected Profit
  - Expected ROI
  - Assumptions (win rate, avg odds, avg stake)

**Calculation Method:**
```typescript
// Use REAL average stake from bet history
const avgStake = bets.length > 0
  ? Math.round(bets.reduce((sum, bet) => sum + bet.stake, 0) / bets.length)
  : tracker.base_stake; // Fallback to Level 1 for new trackers

// Expected profit per bet
const expectedProfitPerBet = 
  (winRate × avgStake × (avgOdds - 1)) - ((1 - winRate) × avgStake);

// Total expected profit
const expectedProfit = expectedProfitPerBet × expectedBets;
const expectedROI = (expectedProfit / current_bankroll) × 100;
```

**Three Projection Methods:**
1. **"historical-average"** - 10+ bets: Most accurate
2. **"partial-history"** - 1-9 bets: Uses available data
3. **"level2-fallback"** - 0 bets: Conservative Level 2 estimate

**Low Sample Warning:**
Shows alert if fewer than 10 settled bets exist.

#### 3. Betting Levels Card

**Purpose:** Visual representation of all stake levels

**Features:**
- Shows mode emoji (🔥 Normal or 🐢 Turtle)
- Grid of all levels (responsive: 2-6 columns)
- Each level shows:
  - Level number
  - Stake amount
  - Multiplier
  - "Current" badge if active level
- Current level highlighted with primary border

**Example (Normal 6):**
```
Level 1    Level 2    Level 3    Level 4    Level 5    Level 6
₦83        ₦249       ₦581       ₦1,245     ₦2,573     ₦5,229
×1         ×3         ×7         ×15        ×31        ×63
           [CURRENT]
```

#### 4. Bet History Table

**Purpose:** Complete audit trail of all bets

**Columns:**
- Date (pick date)
- Match (home vs away teams)
- Selection (Over/Under X.X)
- Level (badge)
- Stake (₦ formatted)
- Result (Won/Lost/Void badge - colored)
- Profit (green/red, ₦ formatted)
- Bankroll (after bet)

**Sorting:** Newest first

**Empty State:**
```
No bets yet. Waiting for 2.0 odds picks to be settled.
```

---

## ROI PROJECTIONS

### Current Implementation (Fixed as of Jan 12, 2026)

**Problem Solved:**
Original projection used **average across all 6 levels** (₦2,000 for ₦100 base), which was unrealistic because:
- You don't bet ₦2,000 every day
- You only bet that if you're at Level 3
- If system works, you're mostly at Level 1

**Solution:**
Now uses **historical average stake** from actual bets:

```typescript
const avgStake = bets.length > 0
  ? Math.round(bets.reduce((sum, bet) => sum + bet.stake, 0) / bets.length)
  : levels[1]?.stake || tracker.base_stake * 3; // Level 2 fallback
```

**Why Level 2 Fallback?**
- Level 1 (₦100) is too optimistic (assumes never losing)
- Level 2 (₦300) reflects some early losses before finding rhythm
- More realistic baseline for new trackers

### Comparison Example

**Setup:**
- Bankroll: ₦10,000
- Base Stake: ₦100 (Level 1)
- Win Rate: 60%
- Avg Odds: 2.05
- Projection: 30 days

**OLD METHOD (All Levels Average):**
- Avg Stake: ₦2,000 (average of L1-L6)
- Expected Profit Per Bet: ₦460
- 30-Day Profit: ₦13,800
- 30-Day ROI: **138%** ⚠️ UNREALISTIC

**NEW METHOD (Historical Average - Realistic Mix):**
- Historical Bets: 10×L1, 5×L2, 3×L3, 2×L4
- Avg Stake: ₦380
- Expected Profit Per Bet: ₦87
- 30-Day Profit: ₦2,622
- 30-Day ROI: **26%** ✅ REALISTIC

**NEW METHOD (Level 2 Fallback - No History):**
- Avg Stake: ₦300 (Level 2)
- Expected Profit Per Bet: ₦69
- 30-Day Profit: ₦2,070
- 30-Day ROI: **21%** ✅ CONSERVATIVE

---

## SIMULATOR FEATURE

**Location:** `/dashboard/edidangle` → "Simulate" button

**Purpose:** Test different scenarios before creating real tracker

### Inputs

**1. Strategy Mode**
- Normal 🔥 or Turtle 🐢

**2. Levels**
- Normal: 6, 7, 8
- Turtle: 8, 9, 10

**3. Starting Bankroll**
- Min: ₦1,000
- Max: ₦100,000,000
- Step: ₦1,000

**4. Win Rate Source**
- **Platform Data:** Uses real AI model's historical win rate
- **Custom:** User specifies 30-80%

**5. Max Losing Streak** (Custom mode only)
- 1-10 consecutive losses
- Warning if > 7 (unrealistic)

**6. Days to Simulate**
- 14-365 days

### Simulation Process

**Method:** Monte Carlo (1,000 paths)

**Algorithm:**
```typescript
for (let path = 0; path < 1000; path++) {
  let bankroll = startingBankroll;
  let level = 1;
  let currentStreak = 0;
  
  for (let day = 0; day < days; day++) {
    const stake = calculateLevelStake(baseStake, level, mode, maxLevel);
    
    // Can't bet more than bankroll
    if (stake > bankroll) {
      busted++;
      break; // This path goes bust
    }
    
    // Generate random result based on win rate
    const won = Math.random() < winRate;
    
    if (won) {
      bankroll += stake * (avgOdds - 1);
      level = 1; // Reset
      currentStreak = 0;
    } else {
      bankroll -= stake;
      level = Math.min(level + 1, maxLevel);
      currentStreak++;
      
      // Enforce max streak if custom mode
      if (custom && currentStreak >= maxStreak) {
        level = 1; // Reset after max streak
        currentStreak = 0;
      }
    }
    
    maxLevelHit = Math.max(maxLevelHit, level);
  }
  
  finalBankrolls.push(bankroll);
}
```

**Statistical Analysis:**
- Sort all 1,000 final bankrolls
- **Best Case:** 90th percentile (top 10%)
- **Average Case:** 50th percentile (median)
- **Worst Case:** 10th percentile (bottom 10%)
- **Bankruptcy Risk:** % of paths that went to ₦0
- **Max Level Hit:** Highest level reached across all paths

### Output Display

**Results Card Shows:**

**Best Case (90th Percentile)**
```
₦15,000
+50.0% ROI
```

**Average Case (50th Percentile)**
```
₦12,000
+20.0% ROI
```

**Worst Case (10th Percentile)**
```
₦8,500
-15.0% ROI
```

**Risk Metrics:**
```
Bankruptcy Risk: 2.5%
Max Level Hit: Level 5
```

**Assumptions:**
```
• Win rate: 55.0% (real platform data)
• Avg odds: 2.05 (from historical picks)
• Base stake: ₦83
• Mode: Normal 🔥 (6 levels)
```

**Interpretation Guide:**
- Bankruptcy Risk < 3%: Safe ✅
- Bankruptcy Risk 3-10%: Moderate ⚠️
- Bankruptcy Risk > 10%: Risky ❌

---

## API ENDPOINTS

### Endpoint: `/api/edidangle`

**Method:** POST

**Actions:**

#### 1. Create Tracker

**Request:**
```json
{
  "action": "create",
  "name": "Main Strategy",
  "startingBankroll": 10000,
  "mode": "normal",
  "maxLevel": 6
}
```

**Process:**
1. Validate inputs (name, bankroll, mode, maxLevel)
2. Calculate base stake: `bankroll / sum(multipliers)`
3. Validate base stake ≥ ₦100
4. Insert into `edidangle_trackers` table
5. Set `is_active = true`, `current_level = 1`

**Response:**
```json
{
  "success": true,
  "tracker": {
    "id": "uuid",
    "name": "Main Strategy",
    "starting_bankroll": 10000,
    "current_bankroll": 10000,
    "base_stake": 83,
    "current_level": 1,
    "max_level": 6,
    "mode": "normal",
    "is_active": true
  }
}
```

#### 2. Apply Bet (Auto-triggered)

**Request:**
```json
{
  "action": "apply_bet",
  "pickId": "uuid",
  "pickStatus": "won",
  "pickOdds": 2.05
}
```

**Process:**
1. Fetch all active trackers
2. For each tracker:
   - Calculate current stake
   - Determine profit/loss
   - Calculate new level
   - Insert bet record
   - Update tracker stats
3. Return count of trackers updated

**Response:**
```json
{
  "success": true,
  "applied": 3
}
```

#### 3. Run Simulation

**Request:**
```json
{
  "action": "edidangle_simulate",
  "mode": "normal",
  "levels": 6,
  "startingBankroll": 10000,
  "winRateMode": "platform",
  "customWinRate": null,
  "maxStreak": 5,
  "days": 30,
  "numPaths": 1000
}
```

**Response:**
```json
{
  "success": true,
  "bestCase": 15000,
  "bestCaseROI": 50.0,
  "avgCase": 12000,
  "avgCaseROI": 20.0,
  "worstCase": 8500,
  "worstCaseROI": -15.0,
  "bustRisk": 2.5,
  "maxLevelReached": 5,
  "winRate": 55.0,
  "avgOdds": 2.05,
  "baseStake": 83,
  "days": 30
}
```

---

## AUTO-APPLICATION SYSTEM

### How Trackers Get Applied to Picks

**Trigger Point:** `api/settle-pick.ts` (admin settlement)

**Flow:**

1. **Admin settles a daily pick:**
   ```typescript
   // In settle-pick.ts
   await supabase
     .from("daily_picks")
     .update({ status: "won", final_total: 2.5 })
     .eq("id", pickId);
   ```

2. **After pick settlement, call Edidangle:**
   ```typescript
   const edidangleResult = await fetch("/api/edidangle", {
     method: "POST",
     body: JSON.stringify({
       action: "apply_bet",
       pickId: pickId,
       pickStatus: "won",
       pickOdds: 2.05,
     }),
   });
   ```

3. **Edidangle function processes ALL active trackers:**
   ```typescript
   const { data: trackers } = await supabase
     .from("edidangle_trackers")
     .select("*")
     .eq("is_active", true);
   
   for (const tracker of trackers) {
     // Apply bet logic here
   }
   ```

4. **Result:** Every active tracker automatically gets a bet record

**Key Properties:**
- Fully automatic (no manual intervention)
- Applies to ALL active trackers simultaneously
- Uses actual pick odds (not assumed 2.0)
- One pick = multiple bets (one per active tracker)
- Complete independence between trackers

---

## COMPLETE USER JOURNEY

### Journey 1: Creating First Tracker

**Step 1:** User visits `/dashboard/edidangle`
- Sees empty state: "No trackers yet"
- Clicks "New Tracker" button

**Step 2:** Choose Strategy Mode
- User clicks "Normal 🔥" (aggressive)
- System sets maxLevel = 6 as default

**Step 3:** Choose Levels
- User sees options: 6, 7, 8
- Selects 6 (keeps default)

**Step 4:** Enter Details
- Name: "My First Tracker"
- Bankroll: ₦10,000

**Step 5:** Review Preview
- System shows:
  - Level 1: ₦83
  - Level 2: ₦249
  - Level 3: ₦581
  - Level 4: ₦1,245
  - Level 5: ₦2,573
  - Level 6: ₦5,229
- Minimum bankroll: ₦9,960 ✅

**Step 6:** Create
- Clicks "Create Tracker"
- System:
  - Validates inputs
  - Calculates base stake (₦83)
  - Inserts tracker
  - Redirects to tracker detail page

**Step 7:** View Tracker
- Shows all stats (zeros initially)
- Level 1 highlighted as current
- Empty bet history

### Journey 2: Watching Tracker Work

**Day 1: First Pick Settled (Won at 2.05)**
- Admin settles daily pick as "won"
- System automatically:
  - Calculates stake: ₦83 (Level 1)
  - Calculates profit: ₦83 × (2.05 - 1) = ₦87
  - Updates bankroll: ₦10,000 → ₦10,087
  - Resets level: 1 → 1 (stayed Level 1)
  - Records bet in history

**User refreshes page and sees:**
- Current Bankroll: ₦10,087
- Total Profit: +₦87 (green)
- Current Level: 1
- Win Rate: 100% (1W-0L-0V)
- ROI: 0.9%
- Bet History: 1 row (won, +₦87)

**Day 2: Second Pick Settled (Lost)**
- Admin settles as "lost"
- System automatically:
  - Calculates stake: ₦83 (Level 1)
  - Calculates profit: -₦83
  - Updates bankroll: ₦10,087 → ₦10,004
  - Advances level: 1 → 2
  - Records bet

**User refreshes and sees:**
- Current Bankroll: ₦10,004
- Total Profit: +₦4 (still green, barely)
- Current Level: **2** (changed!)
- Win Rate: 50% (1W-1L-0V)
- ROI: 0.0%
- Next Stake: ₦249 (Level 2 amount)
- Bet History: 2 rows

**Day 3: Third Pick Settled (Void)**
- Admin settles as "void"
- System automatically:
  - Calculates stake: ₦249 (Level 2)
  - Profit: ₦0 (stake returned)
  - Bankroll: ₦10,004 → ₦10,004 (no change)
  - Level: 2 → 2 (stays at Level 2)
  - Records bet as "void"

**User refreshes and sees:**
- Current Bankroll: ₦10,004 (unchanged)
- Current Level: **2** (stayed!)
- Win Rate: 50% (1W-1L-1V)
- Next Stake: ₦249 (still Level 2)
- Bet History: 3 rows

**Day 4: Fourth Pick Settled (Won at 2.10)**
- Admin settles as "won"
- System automatically:
  - Stake: ₦249 (Level 2)
  - Profit: ₦249 × (2.10 - 1) = ₦274
  - Bankroll: ₦10,004 → ₦10,278
  - Level: 2 → **1** (reset on win!)
  - Records bet

**User refreshes and sees:**
- Current Bankroll: ₦10,278
- Total Profit: +₦278 (green)
- Current Level: **1** (back to start!)
- Win Rate: 50% (2W-2L-1V, voids not counted)
- ROI: 2.8%
- Next Stake: ₦83 (back to Level 1)

### Journey 3: Using Simulator Before Creating

**Step 1:** Click "Simulate" on main page

**Step 2:** Configure Simulation
- Mode: Normal 🔥
- Levels: 6
- Bankroll: ₦10,000
- Win Rate: Platform Data
- Days: 30

**Step 3:** Run Simulation
- System runs 1,000 Monte Carlo paths
- Shows results:
  - Best Case: ₦12,500 (+25% ROI)
  - Average: ₦10,500 (+5% ROI)
  - Worst Case: ₦8,000 (-20% ROI)
  - Bankruptcy Risk: 1.2%
  - Max Level: 5

**Step 4:** Decision Making
- User sees realistic expectations
- Decides if bankroll is sufficient
- May adjust to Turtle mode if too risky
- Creates tracker with confidence

---

## TECHNICAL IMPLEMENTATION DETAILS

### File Structure

```
src/
├── lib/
│   └── edidangle.functions.ts         # Core business logic
├── routes/
│   └── dashboard/
│       └── edidangle/
│           ├── index.tsx              # Tracker list page
│           └── $trackerId.tsx         # Tracker detail page
└── integrations/
    └── supabase/
        └── types.ts                   # TypeScript type definitions

api/
└── edidangle.ts                       # API endpoint (Vercel serverless)
```

### Key Dependencies

**Frontend:**
- `@tanstack/react-router` - Routing
- `@tanstack/react-start` - Server functions
- `@supabase/supabase-js` - Database client
- `shadcn/ui` - UI components (Card, Badge, Dialog, etc.)
- `lucide-react` - Icons
- `date-fns` - Date formatting

**Backend:**
- `@vercel/node` - Serverless functions
- Supabase Admin Client - Server-side database access

### Database Indexes

**Performance Optimizations:**

```sql
-- Fast lookup of tracker's bets
CREATE INDEX idx_edidangle_bets_tracker ON edidangle_bets(tracker_id);

-- Fast lookup of bets for a specific pick
CREATE INDEX idx_edidangle_bets_pick ON edidangle_bets(pick_id);

-- Fast filtering of active trackers
CREATE INDEX idx_edidangle_trackers_active ON edidangle_trackers(is_active);
```

### Error Handling

**Validation Checks:**

1. **On Tracker Creation:**
   - Name not empty
   - Bankroll > 0
   - Bankroll ≥ minimum for selected levels
   - Base stake ≥ ₦100
   - Valid mode ('normal' or 'turtle')
   - Valid maxLevel for mode

2. **On Bet Application:**
   - Tracker exists and is active
   - Pick exists and is settled
   - Valid status ('won', 'lost', 'void', 'push')
   - Valid odds > 1.0

3. **On Simulation:**
   - Bankroll ≥ ₦1,000
   - Bankroll ≤ ₦100,000,000
   - Win rate 30-80% (custom mode)
   - Days 14-365
   - Valid mode and levels

**Graceful Degradation:**
- If bet application fails for one tracker, others continue
- Errors logged but don't break UI
- Shows user-friendly error messages
- Never leaves database in inconsistent state

### Security

**Row Level Security (RLS):**
```sql
-- Trackers are viewable by all authenticated users
CREATE POLICY "Trackers viewable by all"
  ON edidangle_trackers FOR SELECT
  USING (true);

-- Only service role can insert/update/delete
-- (admin-only operations)
```

**API Security:**
- All bet applications require admin API key
- User-facing actions (create tracker) validated server-side
- No direct database writes from client
- Supabase RLS enforces permissions

### Performance Considerations

**Optimization Strategies:**

1. **Batch Operations:**
   - Single query to fetch all active trackers
   - Bulk bet insertions (not currently implemented but possible)

2. **Database Indexes:**
   - Indexed foreign keys (tracker_id, pick_id)
   - Indexed boolean (is_active)

3. **Caching:**
   - Tracker data cached in route loader
   - Re-validated on navigation
   - No real-time updates (refresh to see latest)

4. **Pagination:**
   - Bet history shows all bets (no pagination yet)
   - Could implement if history grows very large (100+ bets)

5. **Calculation Efficiency:**
   - Multipliers pre-defined (no runtime calculation)
   - Base stake calculated once at creation
   - Level stakes calculated on-demand (cheap)

### Mobile Responsiveness

**Breakpoints:**
- Mobile: < 640px
- Tablet: 640px - 1024px
- Desktop: > 1024px

**Adaptive Layouts:**

**Tracker List:**
- Mobile: 1 column grid
- Tablet: 2 columns
- Desktop: 3-4 columns

**Tracker Detail:**
- Mobile: Stacked cards, 2-column stats
- Tablet: 2-column layout
- Desktop: 4-column stats, side-by-side sections

**Betting Levels Grid:**
- Mobile: 2 columns
- Tablet: 3 columns
- Desktop: 6 columns (Normal) or 4 columns (Turtle 8+)

### Future Enhancements (Not Yet Implemented)

**Potential Features:**

1. **Manual Deposits/Withdrawals** (Coming Soon)
   - Add/remove funds from tracker
   - Track net deposits separately from betting profit
   - Recalculate base stake on demand

2. **Compounding Mode** (Planned)
   - Automatically recalculate base stake as bankroll grows
   - Weekly or manual recalibration
   - Risk percentage preservation

3. **Multiple Pick Support**
   - Apply to ACC or Expert Picks (not just daily)
   - Different strategies for different pick types

4. **Advanced Analytics**
   - Bankroll chart over time
   - Level distribution histogram
   - Profit breakdown by sport/odds range

5. **Email Notifications**
   - Alert when reaching high levels
   - Daily/weekly performance summaries
   - Bankruptcy warnings

6. **Custom Multipliers**
   - Allow users to define their own level progression
   - Presets for different risk appetites

7. **Stop-Loss/Take-Profit**
   - Auto-deactivate at bankroll thresholds
   - Lock in profits automatically

8. **Social Features**
   - Share tracker performance
   - Leaderboards
   - Copy successful strategies

---

## SUMMARY

**Edidangle is:**
- ✅ Fully operational in production
- ✅ Automatically applies to all daily picks
- ✅ Supports 2 modes (Normal/Turtle) with 6-10 levels
- ✅ Tracks unlimited independent trackers
- ✅ Provides realistic ROI projections
- ✅ Includes Monte Carlo simulator
- ✅ Has complete audit trail
- ✅ Mobile-responsive UI
- ✅ Mathematically sound

**Current Limitations:**
- ⚠️ No deposits/withdrawals yet
- ⚠️ No compounding feature yet
- ⚠️ No real-time updates (requires refresh)
- ⚠️ No stop-loss automation

**Tech Stack:**
- Frontend: React + TanStack Router
- Backend: Vercel Serverless + Supabase
- Database: PostgreSQL (via Supabase)
- UI: shadcn/ui + Tailwind CSS

---

**End of Documentation**

For questions or issues, contact: Edidiong Ekaette

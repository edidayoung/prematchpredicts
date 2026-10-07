import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { getAnalytics, type TimeRange } from "@/lib/analytics.functions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TrendingUp, TrendingDown, Target, Flame, Snowflake } from "lucide-react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { PageLoader } from "@/components/ui/page-loader";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/analytics")({
  component: AnalyticsPage,
  loaderDeps: ({ search }) => ({ range: (search as any)?.range || "all" }),
  loader: async ({ deps }) => await getAnalytics({ data: { range: deps.range as TimeRange } }),
  pendingComponent: () => (
    <div className="container mx-auto py-4 px-4 sm:py-6 sm:px-6 lg:py-8 lg:px-8 max-w-7xl">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-bold mb-2">Analytics & Insights</h1>
        <p className="text-sm sm:text-base text-muted-foreground">
          Track your performance and identify trends
        </p>
      </div>
      <PageLoader fullScreen={false} />
    </div>
  ),
});

function AnalyticsPage() {
  const navigate = Route.useNavigate();
  const { range: currentRange } = Route.useSearch() as { range?: TimeRange };
  const data = Route.useLoaderData();
  
  const [timeRange, setTimeRange] = useState<TimeRange>(currentRange || "all");
  const [selectedPosition, setSelectedPosition] = useState<number | null>(null);
  const [positionGames, setPositionGames] = useState<any[]>([]);

  const handleRangeChange = (newRange: string) => {
    const range = newRange as TimeRange;
    setTimeRange(range);
    navigate({ search: { range } });
  };

  const handlePositionClick = (position: number) => {
    const positionData = accPickPositions.find(p => p.position === position);
    if (positionData) {
      setSelectedPosition(position);
      setPositionGames(positionData.games);
    }
  };

  const { overview, dailyPicksChart, accStats, accChart, accPickPositions } = data;

  // Format currency
  const formatCurrency = (amount: number) => {
    return `₦${Math.abs(amount).toLocaleString()}`;
  };

  // Format chart data
  const chartData = dailyPicksChart.map(point => ({
    date: new Date(point.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    profit: Math.round(point.cumulativeProfit * 100) / 100,
    winRate: Math.round(point.winRate * 10) / 10,
  }));

  return (
    <div className="container mx-auto py-4 px-4 sm:py-6 sm:px-6 lg:py-8 lg:px-8 max-w-7xl space-y-6 sm:space-y-8">
      {/* Header with Time Range Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold mb-2">Analytics & Insights</h1>
          <p className="text-sm sm:text-base text-muted-foreground">
            Track your performance and identify trends
          </p>
        </div>

        <Tabs value={timeRange} onValueChange={handleRangeChange} className="w-full sm:w-auto">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="7d" className="text-xs sm:text-sm">7 Days</TabsTrigger>
            <TabsTrigger value="30d" className="text-xs sm:text-sm">30 Days</TabsTrigger>
            <TabsTrigger value="all" className="text-xs sm:text-sm">All Time</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Section 1: Overview Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-6">
        {/* Total Picks */}
        <Card>
          <CardHeader className="pb-2 sm:pb-3">
            <CardDescription className="text-xs sm:text-sm">Total Picks</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl">{overview.totalPicks}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {overview.wins}W-{overview.losses}L-{overview.voids}V
            </p>
          </CardContent>
        </Card>

        {/* Win Rate */}
        <Card>
          <CardHeader className="pb-2 sm:pb-3">
            <CardDescription className="text-xs sm:text-sm">Win Rate</CardDescription>
            <CardTitle className="text-2xl sm:text-3xl">
              {overview.winRate.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Badge variant={overview.winRate >= 60 ? "default" : overview.winRate >= 50 ? "secondary" : "destructive"}>
              {overview.wins}-{overview.losses}
            </Badge>
          </CardContent>
        </Card>

        {/* Total Profit */}
        <Card>
          <CardHeader className="pb-2 sm:pb-3">
            <CardDescription className="text-xs sm:text-sm">Total Profit</CardDescription>
            <CardTitle className={`text-2xl sm:text-3xl ${overview.totalProfit >= 0 ? "text-success" : "text-destructive"}`}>
              {overview.totalProfit >= 0 ? "+" : "-"}{formatCurrency(overview.totalProfit)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs sm:text-sm text-muted-foreground">
              ROI: {overview.roi >= 0 ? "+" : ""}{overview.roi.toFixed(1)}%
            </p>
          </CardContent>
        </Card>

        {/* Current Streak */}
        <Card>
          <CardHeader className="pb-2 sm:pb-3">
            <CardDescription className="text-xs sm:text-sm">Current Streak</CardDescription>
            <CardTitle className={`text-2xl sm:text-3xl flex items-center gap-2 ${overview.currentStreak > 0 ? "text-success" : overview.currentStreak < 0 ? "text-destructive" : ""}`}>
              {overview.currentStreak > 0 ? (
                <>
                  <Flame className="h-5 w-5 sm:h-6 sm:w-6" />
                  {overview.currentStreak}W
                </>
              ) : overview.currentStreak < 0 ? (
                <>
                  <Snowflake className="h-5 w-5 sm:h-6 sm:w-6" />
                  {Math.abs(overview.currentStreak)}L
                </>
              ) : (
                "-"
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Best: {overview.longestWinStreak}W
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Section 2: Daily Picks Performance Over Time */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <TrendingUp className="h-5 w-5" />
            Daily Picks Performance Over Time
          </CardTitle>
          <CardDescription>
            Cumulative profit and win rate trend for your 1-game daily picks
          </CardDescription>
        </CardHeader>
        <CardContent>
          {chartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-muted-foreground">
              No data available for this time period
            </div>
          ) : (
            <div className="w-full h-[400px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorWinRate" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis 
                    dataKey="date" 
                    stroke="#ffffff"
                    tick={{ fill: '#ffffff', fontSize: 11 }}
                    tickLine={{ stroke: 'rgba(255,255,255,0.2)' }}
                  />
                  <YAxis 
                    yAxisId="left"
                    stroke="#ffffff"
                    tick={{ fill: '#ffffff', fontSize: 11 }}
                    tickLine={{ stroke: 'rgba(255,255,255,0.2)' }}
                    label={{ 
                      value: 'Profit (₦)', 
                      angle: -90, 
                      position: 'insideLeft', 
                      style: { fill: '#ffffff', fontSize: 11 } 
                    }}
                  />
                  <YAxis 
                    yAxisId="right"
                    orientation="right"
                    stroke="#ffffff"
                    tick={{ fill: '#ffffff', fontSize: 11 }}
                    tickLine={{ stroke: 'rgba(255,255,255,0.2)' }}
                    label={{ 
                      value: 'Win Rate (%)', 
                      angle: 90, 
                      position: 'insideRight', 
                      style: { fill: '#ffffff', fontSize: 11 } 
                    }}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#1f2937',
                      borderColor: '#374151',
                      borderRadius: '8px',
                      padding: '12px',
                      boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.3)',
                      color: '#ffffff'
                    }}
                    itemStyle={{
                      color: '#ffffff'
                    }}
                    labelStyle={{
                      color: '#ffffff',
                      fontWeight: 'bold',
                      marginBottom: '4px'
                    }}
                    formatter={(value: any, name: string) => {
                      if (name === 'profit') return [`₦${value}`, 'Cumulative Profit'];
                      if (name === 'winRate') return [`${value}%`, 'Win Rate'];
                      return [value, name];
                    }}
                  />
                  <Legend 
                    wrapperStyle={{ 
                      paddingTop: '20px',
                      color: '#ffffff'
                    }}
                    iconType="circle"
                    formatter={(value) => {
                      if (value === 'profit') return 'Cumulative Profit';
                      if (value === 'winRate') return 'Win Rate';
                      return value;
                    }}
                  />
                  <Area 
                    yAxisId="left"
                    type="monotone" 
                    dataKey="profit" 
                    stroke="#10B981" 
                    strokeWidth={3}
                    fill="url(#colorProfit)"
                    dot={{ fill: '#10B981', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, stroke: '#10B981', strokeWidth: 2 }}
                  />
                  <Area 
                    yAxisId="right"
                    type="monotone" 
                    dataKey="winRate" 
                    stroke="#3B82F6" 
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    fill="url(#colorWinRate)"
                    dot={{ fill: '#3B82F6', strokeWidth: 2, r: 3 }}
                    activeDot={{ r: 5, stroke: '#3B82F6', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 3: 2-Odds Accumulator Performance */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <Target className="h-5 w-5" />
            2-Odds Accumulator Performance
          </CardTitle>
          <CardDescription>
            Win/Loss performance of your 2-pick parlay slates over time
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 sm:space-y-6">
          {/* ACC Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-3 sm:p-4 rounded-lg bg-secondary/20 border border-border">
              <p className="text-xs sm:text-sm text-muted-foreground mb-1">Total Slates</p>
              <p className="text-xl sm:text-2xl font-bold">{accStats.totalSlates}</p>
            </div>
            <div className="p-3 sm:p-4 rounded-lg bg-secondary/20 border border-border">
              <p className="text-xs sm:text-sm text-muted-foreground mb-1">Win Rate</p>
              <p className="text-xl sm:text-2xl font-bold">
                {accStats.winRate.toFixed(1)}%
              </p>
            </div>
            <div className="p-3 sm:p-4 rounded-lg bg-secondary/20 border border-border">
              <p className="text-xs sm:text-sm text-muted-foreground mb-1">Record</p>
              <p className="text-xl sm:text-2xl font-bold">
                {accStats.won}W-{accStats.lost}L
              </p>
            </div>
            <div className="p-3 sm:p-4 rounded-lg bg-secondary/20 border border-border">
              <p className="text-xs sm:text-sm text-muted-foreground mb-1">Avg Odds</p>
              <p className="text-xl sm:text-2xl font-bold">
                {accStats.avgOdds.toFixed(2)}x
              </p>
            </div>
          </div>

          {/* Win/Loss Chart */}
          {accChart.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-muted-foreground border border-border rounded-lg">
              No ACC data available yet
            </div>
          ) : (
            <div className="w-full h-[350px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={accChart} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorWins" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorLosses" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EF4444" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#EF4444" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis 
                    dataKey="date" 
                    stroke="#ffffff"
                    tick={{ fill: '#ffffff', fontSize: 11 }}
                    tickLine={{ stroke: 'rgba(255,255,255,0.2)' }}
                  />
                  <YAxis 
                    stroke="#ffffff"
                    tick={{ fill: '#ffffff', fontSize: 11 }}
                    tickLine={{ stroke: 'rgba(255,255,255,0.2)' }}
                    label={{ 
                      value: 'Count', 
                      angle: -90, 
                      position: 'insideLeft', 
                      style: { fill: '#ffffff', fontSize: 11 } 
                    }}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#1f2937',
                      borderColor: '#374151',
                      borderRadius: '8px',
                      padding: '12px',
                      boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.3)',
                      color: '#ffffff'
                    }}
                    itemStyle={{
                      color: '#ffffff'
                    }}
                    labelStyle={{
                      color: '#ffffff',
                      fontWeight: 'bold',
                      marginBottom: '4px'
                    }}
                    formatter={(value: any, name: string) => {
                      if (name === 'cumulativeWins') return [value, 'Total Wins'];
                      if (name === 'cumulativeLosses') return [value, 'Total Losses'];
                      if (name === 'winRate') return [`${value}%`, 'Win Rate'];
                      return [value, name];
                    }}
                  />
                  <Legend 
                    wrapperStyle={{ 
                      paddingTop: '20px',
                      color: '#ffffff'
                    }}
                    iconType="circle"
                    formatter={(value) => {
                      if (value === 'cumulativeWins') return 'Wins';
                      if (value === 'cumulativeLosses') return 'Losses';
                      return value;
                    }}
                  />
                  <Area 
                    type="monotone" 
                    dataKey="cumulativeWins" 
                    stroke="#10B981" 
                    strokeWidth={3}
                    fill="url(#colorWins)"
                    dot={{ fill: '#10B981', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, stroke: '#10B981', strokeWidth: 2 }}
                  />
                  <Area 
                    type="monotone" 
                    dataKey="cumulativeLosses" 
                    stroke="#EF4444" 
                    strokeWidth={3}
                    fill="url(#colorLosses)"
                    dot={{ fill: '#EF4444', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, stroke: '#EF4444', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Simple Stats Summary */}
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/30">
              <p className="text-xs text-green-400 mb-1">Wins</p>
              <p className="text-lg sm:text-xl font-bold text-green-500">{accStats.won}</p>
            </div>
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30">
              <p className="text-xs text-red-400 mb-1">Losses</p>
              <p className="text-lg sm:text-xl font-bold text-red-500">{accStats.lost}</p>
            </div>
            <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/30">
              <p className="text-xs text-blue-400 mb-1">Pending</p>
              <p className="text-lg sm:text-xl font-bold text-blue-500">{accStats.pending}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 4: ACC Pick Position Analysis */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Target className="h-4 w-4" />
            ACC Pick Position Performance
          </CardTitle>
          <CardDescription className="text-xs">
            Win rate by pick position • 🔥 badge shows current best
          </CardDescription>
        </CardHeader>
        <CardContent>
          {accPickPositions.length === 0 ? (
            <div className="h-32 flex items-center justify-center text-sm text-muted-foreground border border-border rounded-lg">
              No position data yet
            </div>
          ) : (
            <>
              {(() => {
                // Find the highest win rate (but only among positions with at least 5 games)
                const qualifiedPositions = accPickPositions.filter(p => p.total >= 5);
                
                if (qualifiedPositions.length === 0) {
                  // No one has 5+ games yet, show all data but no badges
                  const bestPositions: typeof accPickPositions = [];
                } else {
                  var maxWinRate = Math.max(...qualifiedPositions.map(p => p.winRate));
                  // All qualified positions with max win rate get the badge
                  var bestPositions = qualifiedPositions.filter(p => p.winRate === maxWinRate);
                }

                return (
                  <div className="overflow-x-auto -mx-2 sm:mx-0">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="text-left py-2 px-2 font-semibold text-muted-foreground">Position</th>
                          <th className="text-right py-2 px-2 font-semibold text-muted-foreground">Win Rate</th>
                          <th className="text-right py-2 px-2 font-semibold text-muted-foreground">Record</th>
                          <th className="text-right py-2 px-2 font-semibold text-muted-foreground hidden sm:table-cell">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {accPickPositions.map((pos) => {
                          const isBest = bestPositions.some(bp => bp.position === pos.position);
                          return (
                            <tr
                              key={pos.position}
                              onClick={() => handlePositionClick(pos.position)}
                              className={`border-b border-border last:border-0 cursor-pointer hover:bg-secondary/20 transition-colors ${
                                isBest ? "bg-[#10B981]/5" : ""
                              }`}
                            >
                              <td className="py-3 px-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold">Pick {pos.position}</span>
                                  {isBest && (
                                    <Badge className="bg-[#10B981] text-white text-[10px] p-1">
                                      <Flame className="h-3 w-3" />
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-2 text-right">
                                <span
                                  className={`font-bold ${
                                    pos.winRate >= 70
                                      ? "text-success"
                                      : pos.winRate >= 50
                                        ? "text-[#10B981]"
                                        : "text-destructive"
                                  }`}
                                >
                                  {pos.winRate.toFixed(1)}%
                                </span>
                              </td>
                              <td className="py-3 px-2 text-right font-mono text-xs">
                                {pos.wins}W-{pos.losses}L
                              </td>
                              <td className="py-3 px-2 text-right font-semibold hidden sm:table-cell">
                                {pos.total}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </>
          )}
        </CardContent>
      </Card>

      {/* Position Games Modal */}
      <Dialog open={selectedPosition !== null} onOpenChange={() => setSelectedPosition(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Pick {selectedPosition} - Game Details</DialogTitle>
            <DialogDescription>
              All games for this pick position
            </DialogDescription>
          </DialogHeader>
          
          {positionGames.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              No games found for this position
            </div>
          ) : (
            <div className="space-y-3">
              {positionGames.map((game: any) => (
                <div 
                  key={game.id} 
                  className={`rounded-lg border p-4 ${
                    game.status === 'won' ? 'border-success/30 bg-success/5' : 
                    game.status === 'lost' ? 'border-destructive/30 bg-destructive/5' : 
                    'border-border bg-secondary/20'
                  }`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex-1">
                      <p className="font-semibold text-sm">
                        {game.home_team} vs {game.away_team}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">{game.league}</p>
                    </div>
                    <Badge variant={
                      game.status === 'won' ? 'default' : 
                      game.status === 'lost' ? 'destructive' : 
                      'secondary'
                    }>
                      {game.status}
                    </Badge>
                  </div>
                  
                  <div className="flex items-center gap-4 text-xs mt-3">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Prediction:</span>
                      <span className="font-semibold">{game.market}: {game.selection}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Odds:</span>
                      <span className="font-semibold">{Number(game.odds).toFixed(2)}</span>
                    </div>
                  </div>
                  
                  <div className="text-xs text-muted-foreground mt-2">
                    {new Date(game.slate_date).toLocaleDateString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

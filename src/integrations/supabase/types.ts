export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      active_sessions: {
        Row: {
          created_at: string | null
          last_seen: string
          logged_in_at: string
          session_id: string
        }
        Insert: {
          created_at?: string | null
          last_seen?: string
          logged_in_at?: string
          session_id: string
        }
        Update: {
          created_at?: string | null
          last_seen?: string
          logged_in_at?: string
          session_id?: string
        }
        Relationships: []
      }
      support_pick_slates: {
        Row: {
          id: string
          slate_date: string
          total_odds: number
          api_called: boolean
          status: string
          profit: number
          created_at: string
        }
        Insert: {
          id?: string
          slate_date: string
          total_odds?: number
          api_called?: boolean
          status?: string
          profit?: number
          created_at?: string
        }
        Update: {
          id?: string
          slate_date?: string
          total_odds?: number
          api_called?: boolean
          status?: string
          profit?: number
          created_at?: string
        }
        Relationships: []
      }
      support_pick_candidates: {
        Row: {
          id: string
          slate_date: string
          slate_id: string | null
          fixture_id: number
          home_team: string
          away_team: string
          league: string | null
          league_id: number | null
          kickoff: string | null
          market: string
          selection: string
          odds: number
          bookmaker: string | null
          bookmaker_count: number | null
          confidence: number | null
          implied_probability: number | null
          edge: number | null
          blocked: boolean
          chosen: boolean
          status: string
          home_goals: number | null
          away_goals: number | null
          ht_home_goals: number | null
          ht_away_goals: number | null
          settled_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          slate_date: string
          slate_id?: string | null
          fixture_id: number
          home_team: string
          away_team: string
          league?: string | null
          league_id?: number | null
          kickoff?: string | null
          market: string
          selection: string
          odds: number
          bookmaker?: string | null
          bookmaker_count?: number | null
          confidence?: number | null
          implied_probability?: number | null
          edge?: number | null
          blocked?: boolean
          chosen?: boolean
          status?: string
          home_goals?: number | null
          away_goals?: number | null
          ht_home_goals?: number | null
          ht_away_goals?: number | null
          settled_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          slate_date?: string
          slate_id?: string | null
          fixture_id?: number
          home_team?: string
          away_team?: string
          league?: string | null
          league_id?: number | null
          kickoff?: string | null
          market?: string
          selection?: string
          odds?: number
          bookmaker?: string | null
          bookmaker_count?: number | null
          confidence?: number | null
          implied_probability?: number | null
          edge?: number | null
          blocked?: boolean
          chosen?: boolean
          status?: string
          home_goals?: number | null
          away_goals?: number | null
          ht_home_goals?: number | null
          ht_away_goals?: number | null
          settled_at?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_pick_candidates_slate_id_fkey"
            columns: ["slate_id"]
            isOneToOne: false
            referencedRelation: "support_pick_slates"
            referencedColumns: ["id"]
          },
        ]
      }
      support_picks: {
        Row: {
          id: string
          slate_id: string
          home_team: string
          away_team: string
          home_team_logo: string | null
          away_team_logo: string | null
          league: string
          kickoff: string | null
          market: string
          selection: string
          odds: number
          reason: string
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          slate_id: string
          home_team: string
          away_team: string
          home_team_logo?: string | null
          away_team_logo?: string | null
          league: string
          kickoff?: string | null
          market: string
          selection: string
          odds: number
          reason: string
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          slate_id?: string
          home_team?: string
          away_team?: string
          home_team_logo?: string | null
          away_team_logo?: string | null
          league?: string
          kickoff?: string | null
          market?: string
          selection?: string
          odds?: number
          reason?: string
          status?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_picks_slate_id_fkey"
            columns: ["slate_id"]
            referencedRelation: "support_pick_slates"
            referencedColumns: ["id"]
          }
        ]
      }
      combo_pick_candidates: {
        Row: {
          id: string
          slate_date: string
          slate_id: string | null
          fixture_id: number
          home_team: string
          away_team: string
          league: string | null
          league_id: number | null
          kickoff: string | null
          market: string
          selection: string
          odds: number
          bookmaker_count: number | null
          confidence: number | null
          implied_probability: number | null
          edge: number | null
          cut: string | null
          favoured: boolean
          chosen: boolean
          status: string
          home_goals: number | null
          away_goals: number | null
          ht_home_goals: number | null
          ht_away_goals: number | null
          settled_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          slate_date: string
          slate_id?: string | null
          fixture_id: number
          home_team: string
          away_team: string
          league?: string | null
          league_id?: number | null
          kickoff?: string | null
          market: string
          selection: string
          odds: number
          bookmaker_count?: number | null
          confidence?: number | null
          implied_probability?: number | null
          edge?: number | null
          cut?: string | null
          favoured?: boolean
          chosen?: boolean
          status?: string
          home_goals?: number | null
          away_goals?: number | null
          ht_home_goals?: number | null
          ht_away_goals?: number | null
          settled_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          slate_date?: string
          slate_id?: string | null
          fixture_id?: number
          home_team?: string
          away_team?: string
          league?: string | null
          league_id?: number | null
          kickoff?: string | null
          market?: string
          selection?: string
          odds?: number
          bookmaker_count?: number | null
          confidence?: number | null
          implied_probability?: number | null
          edge?: number | null
          cut?: string | null
          favoured?: boolean
          chosen?: boolean
          status?: string
          home_goals?: number | null
          away_goals?: number | null
          ht_home_goals?: number | null
          ht_away_goals?: number | null
          settled_at?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "combo_pick_candidates_slate_id_fkey"
            columns: ["slate_id"]
            isOneToOne: false
            referencedRelation: "combo_pick_slates"
            referencedColumns: ["id"]
          },
        ]
      }
      combo_pick_slates: {
        Row: {
          id: string
          slate_date: string
          total_odds: number
          api_called: boolean
          status: string
          profit: number | null
          created_at: string
          settled_at: string | null
        }
        Insert: {
          id?: string
          slate_date: string
          total_odds?: number
          api_called?: boolean
          status?: string
          profit?: number | null
          created_at?: string
          settled_at?: string | null
        }
        Update: {
          id?: string
          slate_date?: string
          total_odds?: number
          api_called?: boolean
          status?: string
          profit?: number | null
          created_at?: string
          settled_at?: string | null
        }
        Relationships: []
      }
      combo_picks: {
        Row: {
          id: string
          slate_id: string
          home_team: string
          away_team: string
          home_team_logo: string | null
          away_team_logo: string | null
          league: string
          kickoff: string
          market: string
          selection: string
          odds: number
          reason: string | null
          confidence: number | null
          bookmaker_count: number | null
          implied_probability: number | null
          edge: number | null
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          slate_id: string
          home_team: string
          away_team: string
          home_team_logo?: string | null
          away_team_logo?: string | null
          league: string
          kickoff: string
          market: string
          selection: string
          odds: number
          reason?: string | null
          confidence?: number | null
          bookmaker_count?: number | null
          implied_probability?: number | null
          edge?: number | null
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          slate_id?: string
          home_team?: string
          away_team?: string
          home_team_logo?: string | null
          away_team_logo?: string | null
          league?: string
          kickoff?: string
          market?: string
          selection?: string
          odds?: number
          reason?: string | null
          confidence?: number | null
          bookmaker_count?: number | null
          implied_probability?: number | null
          edge?: number | null
          status?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "combo_picks_slate_id_fkey"
            columns: ["slate_id"]
            referencedRelation: "combo_pick_slates"
            referencedColumns: ["id"]
          }
        ]
      }
      edidangle_trackers: {
        Row: {
          id: string
          name: string
          starting_bankroll: number
          current_bankroll: number
          base_stake: number
          current_level: number
          max_level: number
          total_bets: number
          wins: number
          losses: number
          voids: number
          total_profit: number
          total_deposits: number
          total_withdrawals: number
          compounding_enabled: boolean
          compounding_enabled_at: string | null
          is_active: boolean
          created_at: string
          locked_at: string
        }
        Insert: {
          id?: string
          name: string
          starting_bankroll: number
          current_bankroll: number
          base_stake: number
          current_level?: number
          max_level?: number
          total_bets?: number
          wins?: number
          losses?: number
          voids?: number
          total_profit?: number
          total_deposits?: number
          total_withdrawals?: number
          compounding_enabled?: boolean
          compounding_enabled_at?: string | null
          is_active?: boolean
          created_at?: string
          locked_at?: string
        }
        Update: {
          id?: string
          name?: string
          starting_bankroll?: number
          current_bankroll?: number
          base_stake?: number
          current_level?: number
          max_level?: number
          total_bets?: number
          wins?: number
          losses?: number
          voids?: number
          total_profit?: number
          total_deposits?: number
          total_withdrawals?: number
          compounding_enabled?: boolean
          compounding_enabled_at?: string | null
          is_active?: boolean
          created_at?: string
          locked_at?: string
        }
        Relationships: []
      }
      edidangle_bets: {
        Row: {
          id: string
          tracker_id: string
          pick_id: string
          level: number
          stake: number
          result: string
          profit: number
          bankroll_before: number
          bankroll_after: number
          created_at: string
          settled_at: string | null
        }
        Insert: {
          id?: string
          tracker_id: string
          pick_id: string
          level: number
          stake: number
          result: string
          profit: number
          bankroll_before: number
          bankroll_after: number
          created_at?: string
          settled_at?: string | null
        }
        Update: {
          id?: string
          tracker_id?: string
          pick_id?: string
          level?: number
          stake?: number
          result?: string
          profit?: number
          bankroll_before?: number
          bankroll_after?: number
          created_at?: string
          settled_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edidangle_bets_tracker_id_fkey"
            columns: ["tracker_id"]
            referencedRelation: "edidangle_trackers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edidangle_bets_pick_id_fkey"
            columns: ["pick_id"]
            referencedRelation: "daily_picks"
            referencedColumns: ["id"]
          }
        ]
      }
      edidangle_transactions: {
        Row: {
          id: string
          tracker_id: string
          type: string
          amount: number
          bankroll_before: number
          bankroll_after: number
          base_stake_before: number | null
          base_stake_after: number | null
          note: string | null
          created_at: string
        }
        Insert: {
          id?: string
          tracker_id: string
          type: string
          amount: number
          bankroll_before: number
          bankroll_after: number
          base_stake_before?: number | null
          base_stake_after?: number | null
          note?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          tracker_id?: string
          type?: string
          amount?: number
          bankroll_before?: number
          bankroll_after?: number
          base_stake_before?: number | null
          base_stake_after?: number | null
          note?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "edidangle_transactions_tracker_id_fkey"
            columns: ["tracker_id"]
            referencedRelation: "edidangle_trackers"
            referencedColumns: ["id"]
          }
        ]
      }
      daily_picks: {
        Row: {
          away_team: string
          bookmaker: string
          commence_time: string
          confidence: number
          created_at: string
          event_id: string
          final_total: number | null
          home_team: string
          id: string
          line: number
          odds: number
          pick_date: string
          profit: number | null
          reasoning: string
          selection: string
          settled_at: string | null
          sport_key: string
          sport_title: string
          stake: number
          status: string
          edge: number | null
          adjusted_win_prob: number | null
        }
        Insert: {
          away_team: string
          bookmaker: string
          commence_time: string
          confidence?: number
          created_at?: string
          event_id: string
          final_total?: number | null
          home_team: string
          id?: string
          line: number
          odds: number
          pick_date: string
          profit?: number | null
          reasoning?: string
          selection: string
          settled_at?: string | null
          sport_key: string
          sport_title: string
          stake?: number
          status?: string
          edge?: number | null
          adjusted_win_prob?: number | null
        }
        Update: {
          away_team?: string
          bookmaker?: string
          commence_time?: string
          confidence?: number
          created_at?: string
          event_id?: string
          final_total?: number | null
          home_team?: string
          id?: string
          line?: number
          odds?: number
          pick_date?: string
          profit?: number | null
          reasoning?: string
          selection?: string
          settled_at?: string | null
          sport_key?: string
          sport_title?: string
          stake?: number
          status?: string
          edge?: number | null
          adjusted_win_prob?: number | null
        }
        Relationships: []
      }
      games: {
        Row: {
          id: string
          game_id: number
          home_team_id: number
          away_team_id: number
          home_team_score: number
          away_team_score: number
          game_date: string
          season: number
          created_at: string
        }
        Insert: {
          id?: string
          game_id: number
          home_team_id: number
          away_team_id: number
          home_team_score: number
          away_team_score: number
          game_date: string
          season: number
          created_at?: string
        }
        Update: {
          id?: string
          game_id?: number
          home_team_id?: number
          away_team_id?: number
          home_team_score?: number
          away_team_score?: number
          game_date?: string
          season?: number
          created_at?: string
        }
        Relationships: []
      }
      nba_teams: {
        Row: {
          id: string
          team_id: number
          team_name: string
          abbreviation: string
          city: string
          conference: string
          division: string
          created_at: string
        }
        Insert: {
          id?: string
          team_id: number
          team_name: string
          abbreviation: string
          city: string
          conference: string
          division: string
          created_at?: string
        }
        Update: {
          id?: string
          team_id?: number
          team_name?: string
          abbreviation?: string
          city?: string
          conference?: string
          division?: string
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const


export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "ai_runs": {
                  Row: {
                    "cache_read_tokens": number,"cache_write_tokens": number,"cost_usd": number,"error": string | null,"id": string,"input_tokens": number,"label": string,"latency_ms": number,"model": string,"ok": boolean,"output_tokens": number,"prompt_version": string,"snapshot_id": string | null,"started_at": string
                  }
                  Insert: {
                    "cache_read_tokens"?: number,"cache_write_tokens"?: number,"cost_usd"?: number,"error"?: string | null,"id"?: string,"input_tokens"?: number,"label": string,"latency_ms"?: number,"model": string,"ok": boolean,"output_tokens"?: number,"prompt_version": string,"snapshot_id"?: string | null,"started_at": string
                  }
                  Update: {
                    "cache_read_tokens"?: number,"cache_write_tokens"?: number,"cost_usd"?: number,"error"?: string | null,"id"?: string,"input_tokens"?: number,"label"?: string,"latency_ms"?: number,"model"?: string,"ok"?: boolean,"output_tokens"?: number,"prompt_version"?: string,"snapshot_id"?: string | null,"started_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_runs_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: false
      referencedRelation: "market_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_analyses": {
                  Row: {
                    "event_risk": boolean,"fundamental": NonNullable<Json>,"id": string,"metrics": NonNullable<Json>,"price": number,"rank": number,"snapshot_id": string,"symbol": string,"technical": NonNullable<Json>
                  }
                  Insert: {
                    "event_risk"?: boolean,"fundamental": NonNullable<Json>,"id"?: string,"metrics": NonNullable<Json>,"price": number,"rank": number,"snapshot_id": string,"symbol": string,"technical": NonNullable<Json>
                  }
                  Update: {
                    "event_risk"?: boolean,"fundamental"?: NonNullable<Json>,"id"?: string,"metrics"?: NonNullable<Json>,"price"?: number,"rank"?: number,"snapshot_id"?: string,"symbol"?: string,"technical"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_analyses_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: false
      referencedRelation: "market_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"briefings": {
                  Row: {
                    "created_at": string,"id": string,"market_note": string,"mode": Database["public"]['Enums']["analysis_mode"],"snapshot_id": string
                  }
                  Insert: {
                    "created_at"?: string,"id"?: string,"market_note"?: string,"mode": Database["public"]['Enums']["analysis_mode"],"snapshot_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"market_note"?: string,"mode"?: Database["public"]['Enums']["analysis_mode"],"snapshot_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "briefings_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: false
      referencedRelation: "market_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"idea_outcomes": {
                  Row: {
                    "evaluated_at": string,"idea_id": string,"max_adverse_pct": number | null,"max_favorable_pct": number | null,"result_pct": number | null,"status": Database["public"]['Enums']["idea_status"]
                  }
                  Insert: {
                    "evaluated_at"?: string,"idea_id": string,"max_adverse_pct"?: number | null,"max_favorable_pct"?: number | null,"result_pct"?: number | null,"status": Database["public"]['Enums']["idea_status"]
                  }
                  Update: {
                    "evaluated_at"?: string,"idea_id"?: string,"max_adverse_pct"?: number | null,"max_favorable_pct"?: number | null,"result_pct"?: number | null,"status"?: Database["public"]['Enums']["idea_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "idea_outcomes_idea_id_fkey"
      columns: ["idea_id"]
isOneToOne: true
      referencedRelation: "ideas"
      referencedColumns: ["id"]
    }
                  ]
                },"ideas": {
                  Row: {
                    "atr_pct": number,"briefing_id": string,"confidence": number,"confidence_by_mode": number,"created_at": string,"direction": Database["public"]['Enums']["trade_direction"],"entry_high": number,"entry_low": number,"event_risk": boolean,"fundamental_alignment": number,"fundamental_reason": string,"funding_rate": number | null,"horizon": Database["public"]['Enums']["trade_horizon"],"id": string,"invalidation": string,"lessons": (string)[],"leverage": number,"liquidity_rank": number,"risk": NonNullable<Json>,"risk_level": Database["public"]['Enums']["risk_level"],"risk_score": number,"status": Database["public"]['Enums']["idea_status"],"stop": number,"symbol": string,"target_1": number,"target_2": number | null,"technical_alignment": number,"technical_reason": string,"thesis": string
                  }
                  Insert: {
                    "atr_pct": number,"briefing_id": string,"confidence": number,"confidence_by_mode": number,"created_at"?: string,"direction": Database["public"]['Enums']["trade_direction"],"entry_high": number,"entry_low": number,"event_risk"?: boolean,"fundamental_alignment": number,"fundamental_reason": string,"funding_rate"?: number | null,"horizon": Database["public"]['Enums']["trade_horizon"],"id"?: string,"invalidation": string,"lessons"?: (string)[],"leverage": number,"liquidity_rank": number,"risk": NonNullable<Json>,"risk_level": Database["public"]['Enums']["risk_level"],"risk_score": number,"status"?: Database["public"]['Enums']["idea_status"],"stop": number,"symbol": string,"target_1": number,"target_2"?: number | null,"technical_alignment": number,"technical_reason": string,"thesis": string
                  }
                  Update: {
                    "atr_pct"?: number,"briefing_id"?: string,"confidence"?: number,"confidence_by_mode"?: number,"created_at"?: string,"direction"?: Database["public"]['Enums']["trade_direction"],"entry_high"?: number,"entry_low"?: number,"event_risk"?: boolean,"fundamental_alignment"?: number,"fundamental_reason"?: string,"funding_rate"?: number | null,"horizon"?: Database["public"]['Enums']["trade_horizon"],"id"?: string,"invalidation"?: string,"lessons"?: (string)[],"leverage"?: number,"liquidity_rank"?: number,"risk"?: NonNullable<Json>,"risk_level"?: Database["public"]['Enums']["risk_level"],"risk_score"?: number,"status"?: Database["public"]['Enums']["idea_status"],"stop"?: number,"symbol"?: string,"target_1"?: number,"target_2"?: number | null,"technical_alignment"?: number,"technical_reason"?: string,"thesis"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ideas_briefing_id_fkey"
      columns: ["briefing_id"]
isOneToOne: false
      referencedRelation: "briefings"
      referencedColumns: ["id"]
    }
                  ]
                },"league_members": {
                  Row: {
                    "joined_at": string,"league_id": string,"role": string,"user_id": string
                  }
                  Insert: {
                    "joined_at"?: string,"league_id": string,"role"?: string,"user_id": string
                  }
                  Update: {
                    "joined_at"?: string,"league_id"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_members_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "league_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"leagues": {
                  Row: {
                    "created_at": string,"id": string,"invite_code": string,"name": string,"owner_id": string,"starting_capital": number
                  }
                  Insert: {
                    "created_at"?: string,"id"?: string,"invite_code"?: string,"name": string,"owner_id": string,"starting_capital"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invite_code"?: string,"name"?: string,"owner_id"?: string,"starting_capital"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "leagues_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ledger_entries": {
                  Row: {
                    "amount": number,"created_at": string,"id": number,"kind": Database["public"]['Enums']["ledger_kind"],"note": string | null,"portfolio_id": string,"position_id": string | null
                  }
                  Insert: {
                    "amount": number,"created_at"?: string,"id"?: never,"kind": Database["public"]['Enums']["ledger_kind"],"note"?: string | null,"portfolio_id": string,"position_id"?: string | null
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"id"?: never,"kind"?: Database["public"]['Enums']["ledger_kind"],"note"?: string | null,"portfolio_id"?: string,"position_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ledger_entries_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_entries_position_id_fkey"
      columns: ["position_id"]
isOneToOne: false
      referencedRelation: "positions"
      referencedColumns: ["id"]
    }
                  ]
                },"market_snapshots": {
                  Row: {
                    "cost_usd": number,"created_at": string,"data": NonNullable<Json>,"fear_greed": Json | null,"global_market": Json | null,"id": string,"models": NonNullable<Json>,"prompt_version": string,"recap": Json | null,"taken_at": string,"warnings": (string)[]
                  }
                  Insert: {
                    "cost_usd"?: number,"created_at"?: string,"data": NonNullable<Json>,"fear_greed"?: Json | null,"global_market"?: Json | null,"id"?: string,"models": NonNullable<Json>,"prompt_version": string,"recap"?: Json | null,"taken_at": string,"warnings"?: (string)[]
                  }
                  Update: {
                    "cost_usd"?: number,"created_at"?: string,"data"?: NonNullable<Json>,"fear_greed"?: Json | null,"global_market"?: Json | null,"id"?: string,"models"?: NonNullable<Json>,"prompt_version"?: string,"recap"?: Json | null,"taken_at"?: string,"warnings"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"orders": {
                  Row: {
                    "created_at": string,"direction": Database["public"]['Enums']["trade_direction"],"executed_at": string | null,"id": string,"idea_id": string | null,"leverage": number,"margin": number,"portfolio_id": string,"reject_reason": string | null,"status": Database["public"]['Enums']["order_status"],"stop": number | null,"symbol": string,"target": number | null
                  }
                  Insert: {
                    "created_at"?: string,"direction": Database["public"]['Enums']["trade_direction"],"executed_at"?: string | null,"id"?: string,"idea_id"?: string | null,"leverage": number,"margin": number,"portfolio_id": string,"reject_reason"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"stop"?: number | null,"symbol": string,"target"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"direction"?: Database["public"]['Enums']["trade_direction"],"executed_at"?: string | null,"id"?: string,"idea_id"?: string | null,"leverage"?: number,"margin"?: number,"portfolio_id"?: string,"reject_reason"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"stop"?: number | null,"symbol"?: string,"target"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_idea_id_fkey"
      columns: ["idea_id"]
isOneToOne: false
      referencedRelation: "ideas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                },"portfolios": {
                  Row: {
                    "created_at": string,"id": string,"league_id": string | null,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"id"?: string,"league_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"league_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "portfolios_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "portfolios_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"positions": {
                  Row: {
                    "close_price": number | null,"closed_at": string | null,"direction": Database["public"]['Enums']["trade_direction"],"entry_price": number,"id": string,"leverage": number,"liquidation_price": number | null,"margin": number,"opened_at": string,"order_id": string | null,"portfolio_id": string,"quantity": number,"realized_pnl": number | null,"status": Database["public"]['Enums']["position_status"],"stop": number | null,"symbol": string,"target": number | null
                  }
                  Insert: {
                    "close_price"?: number | null,"closed_at"?: string | null,"direction": Database["public"]['Enums']["trade_direction"],"entry_price": number,"id"?: string,"leverage": number,"liquidation_price"?: number | null,"margin": number,"opened_at"?: string,"order_id"?: string | null,"portfolio_id": string,"quantity": number,"realized_pnl"?: number | null,"status"?: Database["public"]['Enums']["position_status"],"stop"?: number | null,"symbol": string,"target"?: number | null
                  }
                  Update: {
                    "close_price"?: number | null,"closed_at"?: string | null,"direction"?: Database["public"]['Enums']["trade_direction"],"entry_price"?: number,"id"?: string,"leverage"?: number,"liquidation_price"?: number | null,"margin"?: number,"opened_at"?: string,"order_id"?: string | null,"portfolio_id"?: string,"quantity"?: number,"realized_pnl"?: number | null,"status"?: Database["public"]['Enums']["position_status"],"stop"?: number | null,"symbol"?: string,"target"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "positions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "positions_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"display_name": string,"id": string
                  }
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name"?: string,"id": string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name"?: string,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"trader_profiles": {
                  Row: {
                    "briefing_hour": number,"excluded_symbols": (string)[],"experience": string,"horizon": Database["public"]['Enums']["trade_horizon"],"max_leverage": number,"max_risk": Database["public"]['Enums']["risk_level"],"mode": Database["public"]['Enums']["analysis_mode"],"notify_email": boolean,"onboarded_at": string | null,"technical_weight": number,"timezone": string,"updated_at": string,"user_id": string,"watchlist": (string)[]
                  }
                  Insert: {
                    "briefing_hour"?: number,"excluded_symbols"?: (string)[],"experience"?: string,"horizon"?: Database["public"]['Enums']["trade_horizon"],"max_leverage"?: number,"max_risk"?: Database["public"]['Enums']["risk_level"],"mode"?: Database["public"]['Enums']["analysis_mode"],"notify_email"?: boolean,"onboarded_at"?: string | null,"technical_weight"?: number,"timezone"?: string,"updated_at"?: string,"user_id": string,"watchlist"?: (string)[]
                  }
                  Update: {
                    "briefing_hour"?: number,"excluded_symbols"?: (string)[],"experience"?: string,"horizon"?: Database["public"]['Enums']["trade_horizon"],"max_leverage"?: number,"max_risk"?: Database["public"]['Enums']["risk_level"],"mode"?: Database["public"]['Enums']["analysis_mode"],"notify_email"?: boolean,"onboarded_at"?: string | null,"technical_weight"?: number,"timezone"?: string,"updated_at"?: string,"user_id"?: string,"watchlist"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "trader_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "join_league":
{ Args: { "p_code": string }; Returns: string
                           },
"league_standings":
{ Args: { "p_league": string }; Returns: {
              "balance": number,"display_name": string,"joined_at": string,"user_id": string
            }[]
                           }
          }
          Enums: {
            "analysis_mode": "tecnico"|"fundamental"|"hibrido","idea_status": "pendiente"|"activa"|"objetivo"|"stop"|"liquidada"|"expirada","ledger_kind": "deposito"|"margen_bloqueado"|"margen_liberado"|"pnl_realizado"|"funding"|"comision"|"liquidacion","order_status": "pendiente"|"ejecutada"|"rechazada"|"cancelada","position_status": "abierta"|"cerrada"|"liquidada","risk_level": "conservadora"|"moderada"|"riesgosa"|"peligrosa","trade_direction": "long"|"short","trade_horizon": "intradia"|"swing"|"posicion"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "analysis_mode": ["tecnico", "fundamental", "hibrido"],"idea_status": ["pendiente", "activa", "objetivo", "stop", "liquidada", "expirada"],"ledger_kind": ["deposito", "margen_bloqueado", "margen_liberado", "pnl_realizado", "funding", "comision", "liquidacion"],"order_status": ["pendiente", "ejecutada", "rechazada", "cancelada"],"position_status": ["abierta", "cerrada", "liquidada"],"risk_level": ["conservadora", "moderada", "riesgosa", "peligrosa"],"trade_direction": ["long", "short"],"trade_horizon": ["intradia", "swing", "posicion"]
          }
        }
} as const


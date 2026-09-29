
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
                    "closed_at": string | null,"entered_at": string | null,"entry_price": number | null,"evaluated_at": string,"exit_price": number | null,"idea_id": string,"max_adverse_pct": number | null,"max_favorable_pct": number | null,"result_pct": number | null,"status": Database["public"]['Enums']["idea_status"]
                  }
                  Insert: {
                    "closed_at"?: string | null,"entered_at"?: string | null,"entry_price"?: number | null,"evaluated_at"?: string,"exit_price"?: number | null,"idea_id": string,"max_adverse_pct"?: number | null,"max_favorable_pct"?: number | null,"result_pct"?: number | null,"status": Database["public"]['Enums']["idea_status"]
                  }
                  Update: {
                    "closed_at"?: string | null,"entered_at"?: string | null,"entry_price"?: number | null,"evaluated_at"?: string,"exit_price"?: number | null,"idea_id"?: string,"max_adverse_pct"?: number | null,"max_favorable_pct"?: number | null,"result_pct"?: number | null,"status"?: Database["public"]['Enums']["idea_status"]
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
                    "atr_pct": number,"briefing_id": string,"confidence": number,"confidence_by_mode": number,"created_at": string,"direction": Database["public"]['Enums']["trade_direction"],"entry_high": number,"entry_low": number,"event_risk": boolean,"fundamental_alignment": number,"fundamental_reason": string,"funding_rate": number | null,"horizon": Database["public"]['Enums']["trade_horizon"],"id": string,"invalidation": string,"lessons": (string)[],"leverage": number,"liquidity_rank": number,"risk": NonNullable<Json>,"risk_level": Database["public"]['Enums']["risk_level"],"risk_score": number,"status": Database["public"]['Enums']["idea_status"],"stop": number,"strategy": string | null,"strategy_meta": Json | null,"symbol": string,"target_1": number,"target_2": number | null,"technical_alignment": number,"technical_reason": string,"thesis": string
                  }
                  Insert: {
                    "atr_pct": number,"briefing_id": string,"confidence": number,"confidence_by_mode": number,"created_at"?: string,"direction": Database["public"]['Enums']["trade_direction"],"entry_high": number,"entry_low": number,"event_risk"?: boolean,"fundamental_alignment": number,"fundamental_reason": string,"funding_rate"?: number | null,"horizon": Database["public"]['Enums']["trade_horizon"],"id"?: string,"invalidation": string,"lessons"?: (string)[],"leverage": number,"liquidity_rank": number,"risk": NonNullable<Json>,"risk_level": Database["public"]['Enums']["risk_level"],"risk_score": number,"status"?: Database["public"]['Enums']["idea_status"],"stop": number,"strategy"?: string | null,"strategy_meta"?: Json | null,"symbol": string,"target_1": number,"target_2"?: number | null,"technical_alignment": number,"technical_reason": string,"thesis": string
                  }
                  Update: {
                    "atr_pct"?: number,"briefing_id"?: string,"confidence"?: number,"confidence_by_mode"?: number,"created_at"?: string,"direction"?: Database["public"]['Enums']["trade_direction"],"entry_high"?: number,"entry_low"?: number,"event_risk"?: boolean,"fundamental_alignment"?: number,"fundamental_reason"?: string,"funding_rate"?: number | null,"horizon"?: Database["public"]['Enums']["trade_horizon"],"id"?: string,"invalidation"?: string,"lessons"?: (string)[],"leverage"?: number,"liquidity_rank"?: number,"risk"?: NonNullable<Json>,"risk_level"?: Database["public"]['Enums']["risk_level"],"risk_score"?: number,"status"?: Database["public"]['Enums']["idea_status"],"stop"?: number,"strategy"?: string | null,"strategy_meta"?: Json | null,"symbol"?: string,"target_1"?: number,"target_2"?: number | null,"technical_alignment"?: number,"technical_reason"?: string,"thesis"?: string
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
                    "alerted_at": string | null,"checked_at": string | null,"created_at": string,"direction": Database["public"]['Enums']["trade_direction"],"executed_at": string | null,"exit_plan": Json | null,"expires_at": string | null,"id": string,"idea_id": string | null,"kind": string,"leverage": number,"limit_price": number | null,"margin": number | null,"order_type": string,"portfolio_id": string,"position_id": string | null,"reject_reason": string | null,"status": Database["public"]['Enums']["order_status"],"stop": number | null,"symbol": string,"target": number | null
                  }
                  Insert: {
                    "alerted_at"?: string | null,"checked_at"?: string | null,"created_at"?: string,"direction": Database["public"]['Enums']["trade_direction"],"executed_at"?: string | null,"exit_plan"?: Json | null,"expires_at"?: string | null,"id"?: string,"idea_id"?: string | null,"kind"?: string,"leverage": number,"limit_price"?: number | null,"margin"?: number | null,"order_type"?: string,"portfolio_id": string,"position_id"?: string | null,"reject_reason"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"stop"?: number | null,"symbol": string,"target"?: number | null
                  }
                  Update: {
                    "alerted_at"?: string | null,"checked_at"?: string | null,"created_at"?: string,"direction"?: Database["public"]['Enums']["trade_direction"],"executed_at"?: string | null,"exit_plan"?: Json | null,"expires_at"?: string | null,"id"?: string,"idea_id"?: string | null,"kind"?: string,"leverage"?: number,"limit_price"?: number | null,"margin"?: number | null,"order_type"?: string,"portfolio_id"?: string,"position_id"?: string | null,"reject_reason"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"stop"?: number | null,"symbol"?: string,"target"?: number | null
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
    },{
      foreignKeyName: "orders_position_id_fkey"
      columns: ["position_id"]
isOneToOne: false
      referencedRelation: "positions"
      referencedColumns: ["id"]
    }
                  ]
                },"portfolio_snapshots": {
                  Row: {
                    "cash": number,"equity": number,"id": number,"margin_used": number,"portfolio_id": string,"taken_at": string,"unrealized_pnl": number
                  }
                  Insert: {
                    "cash": number,"equity": number,"id"?: never,"margin_used": number,"portfolio_id": string,"taken_at"?: string,"unrealized_pnl": number
                  }
                  Update: {
                    "cash"?: number,"equity"?: number,"id"?: never,"margin_used"?: number,"portfolio_id"?: string,"taken_at"?: string,"unrealized_pnl"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "portfolio_snapshots_portfolio_id_fkey"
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
                    "alerted_at": string | null,"best_price": number | null,"close_price": number | null,"close_reason": string | null,"closed_at": string | null,"direction": Database["public"]['Enums']["trade_direction"],"entry_price": number,"exit_plan": Json | null,"fees": number,"funding": number,"funding_checked_at": string | null,"funding_until": string | null,"id": string,"idea_id": string | null,"initial_stop": number | null,"initial_target": number | null,"last_price": number | null,"leverage": number,"liquidation_price": number | null,"margin": number,"margin_released": number,"max_hold_until": string | null,"max_price": number | null,"min_price": number | null,"opened_at": string,"order_id": string | null,"partial_alerted_at": string | null,"partial_pnl": number,"partial_price": number | null,"partial_taken_at": string | null,"portfolio_id": string,"quantity": number,"realized_pnl": number | null,"status": Database["public"]['Enums']["position_status"],"stop": number | null,"symbol": string,"target": number | null,"unrealized_pnl": number,"updated_at": string
                  }
                  Insert: {
                    "alerted_at"?: string | null,"best_price"?: number | null,"close_price"?: number | null,"close_reason"?: string | null,"closed_at"?: string | null,"direction": Database["public"]['Enums']["trade_direction"],"entry_price": number,"exit_plan"?: Json | null,"fees"?: number,"funding"?: number,"funding_checked_at"?: string | null,"funding_until"?: string | null,"id"?: string,"idea_id"?: string | null,"initial_stop"?: number | null,"initial_target"?: number | null,"last_price"?: number | null,"leverage": number,"liquidation_price"?: number | null,"margin": number,"margin_released"?: number,"max_hold_until"?: string | null,"max_price"?: number | null,"min_price"?: number | null,"opened_at"?: string,"order_id"?: string | null,"partial_alerted_at"?: string | null,"partial_pnl"?: number,"partial_price"?: number | null,"partial_taken_at"?: string | null,"portfolio_id": string,"quantity": number,"realized_pnl"?: number | null,"status"?: Database["public"]['Enums']["position_status"],"stop"?: number | null,"symbol": string,"target"?: number | null,"unrealized_pnl"?: number,"updated_at"?: string
                  }
                  Update: {
                    "alerted_at"?: string | null,"best_price"?: number | null,"close_price"?: number | null,"close_reason"?: string | null,"closed_at"?: string | null,"direction"?: Database["public"]['Enums']["trade_direction"],"entry_price"?: number,"exit_plan"?: Json | null,"fees"?: number,"funding"?: number,"funding_checked_at"?: string | null,"funding_until"?: string | null,"id"?: string,"idea_id"?: string | null,"initial_stop"?: number | null,"initial_target"?: number | null,"last_price"?: number | null,"leverage"?: number,"liquidation_price"?: number | null,"margin"?: number,"margin_released"?: number,"max_hold_until"?: string | null,"max_price"?: number | null,"min_price"?: number | null,"opened_at"?: string,"order_id"?: string | null,"partial_alerted_at"?: string | null,"partial_pnl"?: number,"partial_price"?: number | null,"partial_taken_at"?: string | null,"portfolio_id"?: string,"quantity"?: number,"realized_pnl"?: number | null,"status"?: Database["public"]['Enums']["position_status"],"stop"?: number | null,"symbol"?: string,"target"?: number | null,"unrealized_pnl"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "positions_idea_id_fkey"
      columns: ["idea_id"]
isOneToOne: false
      referencedRelation: "ideas"
      referencedColumns: ["id"]
    },{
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
                },"price_alerts": {
                  Row: {
                    "checked_at": string | null,"created_at": string,"direction": string,"id": string,"note": string | null,"price": number,"symbol": string,"triggered_at": string | null,"triggered_price": number | null,"user_id": string
                  }
                  Insert: {
                    "checked_at"?: string | null,"created_at"?: string,"direction": string,"id"?: string,"note"?: string | null,"price": number,"symbol": string,"triggered_at"?: string | null,"triggered_price"?: number | null,"user_id": string
                  }
                  Update: {
                    "checked_at"?: string | null,"created_at"?: string,"direction"?: string,"id"?: string,"note"?: string | null,"price"?: number,"symbol"?: string,"triggered_at"?: string | null,"triggered_price"?: number | null,"user_id"?: string
                  }
                  Relationships: [
                    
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
                },"strategy_reports": {
                  Row: {
                    "coins": number,"filtered": NonNullable<Json>,"generated_at": string,"patterns": Json | null,"period_from": string,"period_to": string,"signals": NonNullable<Json>,"snapshot_id": string,"summaries": NonNullable<Json>
                  }
                  Insert: {
                    "coins": number,"filtered"?: NonNullable<Json>,"generated_at": string,"patterns"?: Json | null,"period_from": string,"period_to": string,"signals"?: NonNullable<Json>,"snapshot_id": string,"summaries": NonNullable<Json>
                  }
                  Update: {
                    "coins"?: number,"filtered"?: NonNullable<Json>,"generated_at"?: string,"patterns"?: Json | null,"period_from"?: string,"period_to"?: string,"signals"?: NonNullable<Json>,"snapshot_id"?: string,"summaries"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "strategy_reports_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: true
      referencedRelation: "market_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"strategy_runs": {
                  Row: {
                    "base_asset": string,"buy_hold_pct": number,"candles": number,"compounded": NonNullable<Json>,"created_at": string,"evidence": string,"id": number,"last_year": NonNullable<Json>,"open_trade": Json | null,"period_from": string,"period_to": string,"snapshot_id": string,"stats": NonNullable<Json>,"strategy": string,"symbol": string,"trades": NonNullable<Json>,"years": NonNullable<Json>
                  }
                  Insert: {
                    "base_asset": string,"buy_hold_pct": number,"candles": number,"compounded": NonNullable<Json>,"created_at"?: string,"evidence": string,"id"?: never,"last_year": NonNullable<Json>,"open_trade"?: Json | null,"period_from": string,"period_to": string,"snapshot_id": string,"stats": NonNullable<Json>,"strategy": string,"symbol": string,"trades"?: NonNullable<Json>,"years": NonNullable<Json>
                  }
                  Update: {
                    "base_asset"?: string,"buy_hold_pct"?: number,"candles"?: number,"compounded"?: NonNullable<Json>,"created_at"?: string,"evidence"?: string,"id"?: never,"last_year"?: NonNullable<Json>,"open_trade"?: Json | null,"period_from"?: string,"period_to"?: string,"snapshot_id"?: string,"stats"?: NonNullable<Json>,"strategy"?: string,"symbol"?: string,"trades"?: NonNullable<Json>,"years"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "strategy_runs_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: false
      referencedRelation: "market_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"trade_notes": {
                  Row: {
                    "created_at": string,"lesson": string | null,"order_id": string,"reason": string | null,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"lesson"?: string | null,"order_id": string,"reason"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"lesson"?: string | null,"order_id"?: string,"reason"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trade_notes_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"trader_profiles": {
                  Row: {
                    "briefing_hour": number,"excluded_symbols": (string)[],"experience": string,"horizon": Database["public"]['Enums']["trade_horizon"],"max_leverage": number,"max_risk": Database["public"]['Enums']["risk_level"],"mode": Database["public"]['Enums']["analysis_mode"],"notify_email": boolean,"onboarded_at": string | null,"protections": NonNullable<Json>,"technical_weight": number,"telegram_alerts": boolean,"telegram_briefing": boolean,"telegram_chat_id": number | null,"telegram_last_briefing_at": string | null,"telegram_last_signals_at": string | null,"telegram_last_weekly_at": string | null,"telegram_link_code": string | null,"telegram_link_expires_at": string | null,"telegram_signals": boolean,"telegram_username": string | null,"telegram_weekly": boolean,"timezone": string,"updated_at": string,"user_id": string,"watchlist": (string)[]
                  }
                  Insert: {
                    "briefing_hour"?: number,"excluded_symbols"?: (string)[],"experience"?: string,"horizon"?: Database["public"]['Enums']["trade_horizon"],"max_leverage"?: number,"max_risk"?: Database["public"]['Enums']["risk_level"],"mode"?: Database["public"]['Enums']["analysis_mode"],"notify_email"?: boolean,"onboarded_at"?: string | null,"protections"?: NonNullable<Json>,"technical_weight"?: number,"telegram_alerts"?: boolean,"telegram_briefing"?: boolean,"telegram_chat_id"?: number | null,"telegram_last_briefing_at"?: string | null,"telegram_last_signals_at"?: string | null,"telegram_last_weekly_at"?: string | null,"telegram_link_code"?: string | null,"telegram_link_expires_at"?: string | null,"telegram_signals"?: boolean,"telegram_username"?: string | null,"telegram_weekly"?: boolean,"timezone"?: string,"updated_at"?: string,"user_id": string,"watchlist"?: (string)[]
                  }
                  Update: {
                    "briefing_hour"?: number,"excluded_symbols"?: (string)[],"experience"?: string,"horizon"?: Database["public"]['Enums']["trade_horizon"],"max_leverage"?: number,"max_risk"?: Database["public"]['Enums']["risk_level"],"mode"?: Database["public"]['Enums']["analysis_mode"],"notify_email"?: boolean,"onboarded_at"?: string | null,"protections"?: NonNullable<Json>,"technical_weight"?: number,"telegram_alerts"?: boolean,"telegram_briefing"?: boolean,"telegram_chat_id"?: number | null,"telegram_last_briefing_at"?: string | null,"telegram_last_signals_at"?: string | null,"telegram_last_weekly_at"?: string | null,"telegram_link_code"?: string | null,"telegram_link_expires_at"?: string | null,"telegram_signals"?: boolean,"telegram_username"?: string | null,"telegram_weekly"?: boolean,"timezone"?: string,"updated_at"?: string,"user_id"?: string,"watchlist"?: (string)[]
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
            "ledger_totals": {
                  Row: {
                    "amount": number | null,"kind": Database["public"]['Enums']["ledger_kind"] | null,"portfolio_id": string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ledger_entries_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "advance_position_stop":
{ Args: { "p_best": number,"p_position": string,"p_stop": number }; Returns: boolean
                           },
"advance_position_target":
{ Args: { "p_position": string,"p_target": number }; Returns: boolean
                           },
"apply_funding":
{ Args: { "p_amount": number,"p_position": string,"p_until": string }; Returns: boolean
                           },
"close_position":
{ Args: { "p_exit": number,"p_fee": number,"p_partial_seen"?: boolean,"p_pnl": number,"p_position": string,"p_reason": string }; Returns: boolean
                           },
"daily_equity":
{ Args: { "p_portfolio": string,"p_since": string,"p_time_zone": string }; Returns: {
              "day": string,"equity": number
            }[]
                           },
"execute_close_order":
{ Args: { "p_exit": number,"p_fee": number,"p_order": string,"p_partial_seen"?: boolean,"p_pnl": number }; Returns: Json
                           },
"execute_open_order":
{ Args: { "p_entry": number,"p_fee": number,"p_liquidation": number,"p_order": string,"p_quantity": number }; Returns: Json
                           },
"join_league":
{ Args: { "p_code": string }; Returns: string
                           },
"latest_market":
{ Args: Record<PropertyKey, never>; Returns: {
              "base_asset": string,"change_24h_pct": number,"closes_30": Json,"image": string,"last_price": number,"name": string,"spark_24h": Json,"symbol": string,"taken_at": string
            }[]
                           },
"league_standings":
{ Args: { "p_league": string }; Returns: {
              "balance": number,"display_name": string,"joined_at": string,"user_id": string
            }[]
                           },
"portfolio_max_drawdown":
{ Args: { "p_portfolio": string }; Returns: number
                           },
"take_partial_profit":
{ Args: { "p_fee": number,"p_fraction": number,"p_pnl": number,"p_position": string,"p_price": number }; Returns: boolean
                           }
          }
          Enums: {
            "analysis_mode": "tecnico"|"fundamental"|"hibrido","idea_status": "pendiente"|"activa"|"objetivo"|"stop"|"liquidada"|"expirada","ledger_kind": "deposito"|"margen_bloqueado"|"margen_liberado"|"pnl_realizado"|"funding"|"comision"|"liquidacion","order_status": "pendiente"|"ejecutada"|"rechazada"|"cancelada"|"vencida","position_status": "abierta"|"cerrada"|"liquidada","risk_level": "conservadora"|"moderada"|"riesgosa"|"peligrosa","trade_direction": "long"|"short","trade_horizon": "intradia"|"swing"|"posicion"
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
            "analysis_mode": ["tecnico", "fundamental", "hibrido"],"idea_status": ["pendiente", "activa", "objetivo", "stop", "liquidada", "expirada"],"ledger_kind": ["deposito", "margen_bloqueado", "margen_liberado", "pnl_realizado", "funding", "comision", "liquidacion"],"order_status": ["pendiente", "ejecutada", "rechazada", "cancelada", "vencida"],"position_status": ["abierta", "cerrada", "liquidada"],"risk_level": ["conservadora", "moderada", "riesgosa", "peligrosa"],"trade_direction": ["long", "short"],"trade_horizon": ["intradia", "swing", "posicion"]
          }
        }
} as const


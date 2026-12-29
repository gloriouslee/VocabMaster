export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      folders: {
        Row: {
          created_at: string
          id: string
          name: string
          parent_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          parent_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          parent_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "folders_parent_same_owner_fk"
            columns: ["parent_id", "user_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      mistake_logs: {
        Row: {
          question_type: string | null
          correct_answer: string
          created_at: string
          id: string
          meaning: string
          resolved: boolean
          resolved_at: string | null
          user_answer: string
          user_id: string
          vocabulary_id: string | null
          word: string
        }
        Insert: {
          question_type?: string | null
          correct_answer: string
          created_at?: string
          id?: string
          meaning: string
          resolved?: boolean
          resolved_at?: string | null
          user_answer: string
          user_id: string
          vocabulary_id?: string | null
          word: string
        }
        Update: {
          question_type?: string | null
          correct_answer?: string
          created_at?: string
          id?: string
          meaning?: string
          resolved?: boolean
          resolved_at?: string | null
          user_answer?: string
          user_id?: string
          vocabulary_id?: string | null
          word?: string
        }
        Relationships: [
          {
            foreignKeyName: "mistake_logs_vocabulary_same_owner_fk"
            columns: ["vocabulary_id", "user_id"]
            isOneToOne: false
            referencedRelation: "vocabularies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      quiz_result_folders: {
        Row: {
          folder_id: string
          quiz_result_id: string
          user_id: string
        }
        Insert: {
          folder_id: string
          quiz_result_id: string
          user_id: string
        }
        Update: {
          folder_id?: string
          quiz_result_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_result_folders_folder_same_owner_fk"
            columns: ["folder_id", "user_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "quiz_result_folders_result_same_owner_fk"
            columns: ["quiz_result_id", "user_id"]
            isOneToOne: false
            referencedRelation: "quiz_results"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      quiz_results: {
        Row: {
          attempt_id: string | null
          answer_details: Json
          correct_count: number
          created_at: string
          id: string
          quiz_format: string | null
          quiz_source: string | null
          score_percent: number
          total_questions: number
          user_id: string
          wrong_count: number
        }
        Insert: {
          attempt_id?: string | null
          answer_details?: Json
          correct_count: number
          created_at?: string
          id?: string
          quiz_format?: string | null
          quiz_source?: string | null
          score_percent: number
          total_questions: number
          user_id: string
          wrong_count: number
        }
        Update: {
          attempt_id?: string | null
          answer_details?: Json
          correct_count?: number
          created_at?: string
          id?: string
          quiz_format?: string | null
          quiz_source?: string | null
          score_percent?: number
          total_questions?: number
          user_id?: string
          wrong_count?: number
        }
        Relationships: []
      }
      review_logs: {
        Row: {
          card_mode: string | null
          ease_before: number | null
          elapsed_days: number | null
          id: string
          interval_before: number | null
          rating: Database["public"]["Enums"]["review_rating"]
          relearn: boolean
          reviewed_at: string
          scheduled_interval: number | null
          source: string
          user_id: string
          vocabulary_id: string
        }
        Insert: {
          card_mode?: string | null
          ease_before?: number | null
          elapsed_days?: number | null
          id?: string
          interval_before?: number | null
          rating: Database["public"]["Enums"]["review_rating"]
          relearn?: boolean
          reviewed_at?: string
          scheduled_interval?: number | null
          source?: string
          user_id: string
          vocabulary_id: string
        }
        Update: {
          card_mode?: string | null
          ease_before?: number | null
          elapsed_days?: number | null
          id?: string
          interval_before?: number | null
          rating?: Database["public"]["Enums"]["review_rating"]
          relearn?: boolean
          reviewed_at?: string
          scheduled_interval?: number | null
          source?: string
          user_id?: string
          vocabulary_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_logs_vocabulary_same_owner_fk"
            columns: ["vocabulary_id", "user_id"]
            isOneToOne: false
            referencedRelation: "vocabularies"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      study_sessions: {
        Row: {
          created_at: string
          learning_flags: boolean[]
          relearn_flags: boolean[]
          practice_only: boolean
          current_index: number
          id: string
          rating_counts: Json
          updated_at: string
          user_id: string
          vocabulary_ids: string[]
        }
        Insert: {
          created_at?: string
          learning_flags?: boolean[]
          relearn_flags?: boolean[]
          practice_only?: boolean
          current_index?: number
          id?: string
          rating_counts?: Json
          updated_at?: string
          user_id: string
          vocabulary_ids: string[]
        }
        Update: {
          created_at?: string
          learning_flags?: boolean[]
          relearn_flags?: boolean[]
          practice_only?: boolean
          current_index?: number
          id?: string
          rating_counts?: Json
          updated_at?: string
          user_id?: string
          vocabulary_ids?: string[]
        }
        Relationships: []
      }
      public_profiles: {
        Row: {
          avatar_url: string | null
          display_name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          display_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          display_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      collections: {
        Row: {
          content_hash: string
          created_at: string
          description: string
          id: string
          level: string
          owner_id: string
          published_at: string | null
          source_folder_id: string | null
          subscriber_count: number
          tags: string[]
          title: string
          updated_at: string
          version: number
          visibility: Database["public"]["Enums"]["collection_visibility"]
          word_count: number
        }
        Insert: {
          content_hash?: string
          created_at?: string
          description?: string
          id?: string
          level?: string
          owner_id: string
          published_at?: string | null
          source_folder_id?: string | null
          subscriber_count?: number
          tags?: string[]
          title: string
          updated_at?: string
          version?: number
          visibility?: Database["public"]["Enums"]["collection_visibility"]
          word_count?: number
        }
        Update: {
          content_hash?: string
          created_at?: string
          description?: string
          id?: string
          level?: string
          owner_id?: string
          published_at?: string | null
          source_folder_id?: string | null
          subscriber_count?: number
          tags?: string[]
          title?: string
          updated_at?: string
          version?: number
          visibility?: Database["public"]["Enums"]["collection_visibility"]
          word_count?: number
        }
        Relationships: []
      }
      collection_words: {
        Row: {
          collection_id: string
          collocations: string[]
          example: string
          id: string
          level: string
          meaning: string
          notes: string
          phonetic: string
          position: number
          synonyms: string[]
          word: string
          word_family: string[]
          word_type: Database["public"]["Enums"]["word_type"]
        }
        Insert: {
          collection_id: string
          collocations?: string[]
          example?: string
          id?: string
          level?: string
          meaning: string
          notes?: string
          phonetic?: string
          position: number
          synonyms?: string[]
          word: string
          word_family?: string[]
          word_type?: Database["public"]["Enums"]["word_type"]
        }
        Update: {
          collection_id?: string
          collocations?: string[]
          example?: string
          id?: string
          level?: string
          meaning?: string
          notes?: string
          phonetic?: string
          position?: number
          synonyms?: string[]
          word?: string
          word_family?: string[]
          word_type?: Database["public"]["Enums"]["word_type"]
        }
        Relationships: []
      }
      collection_subscriptions: {
        Row: {
          collection_id: string
          created_at: string
          id: string
          last_synced_at: string
          local_folder_id: string | null
          subscriber_id: string
          synced_version: number
        }
        Insert: {
          collection_id: string
          created_at?: string
          id?: string
          last_synced_at?: string
          local_folder_id?: string | null
          subscriber_id: string
          synced_version: number
        }
        Update: {
          collection_id?: string
          created_at?: string
          id?: string
          last_synced_at?: string
          local_folder_id?: string | null
          subscriber_id?: string
          synced_version?: number
        }
        Relationships: []
      }
      collection_reports: {
        Row: {
          collection_id: string
          created_at: string
          details: string
          id: string
          reason: string
          reporter_id: string
        }
        Insert: {
          collection_id: string
          created_at?: string
          details?: string
          id?: string
          reason: string
          reporter_id: string
        }
        Update: {
          collection_id?: string
          created_at?: string
          details?: string
          id?: string
          reason?: string
          reporter_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          data: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          data?: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          data?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      vocabularies: {
        Row: {
          collocations: string[]
          created_at: string
          ease_factor: number
          example: string
          folder_id: string | null
          id: string
          import_batch_id: string | null
          interval_days: number
          lapse_interval_days: number
          lapses: number
          last_reviewed_at: string | null
          level: string
          meaning: string
          next_review_at: string
          notes: string
          phonetic: string
          productive_successes: number
          repetitions: number
          status: Database["public"]["Enums"]["vocab_status"]
          suspended_at: string | null
          synonyms: string[]
          updated_at: string
          user_id: string
          word: string
          word_family: string[]
          word_type: Database["public"]["Enums"]["word_type"]
        }
        Insert: {
          collocations?: string[]
          created_at?: string
          ease_factor?: number
          example?: string
          folder_id?: string | null
          id?: string
          import_batch_id?: string | null
          interval_days?: number
          lapse_interval_days?: number
          lapses?: number
          last_reviewed_at?: string | null
          level?: string
          meaning: string
          next_review_at?: string
          notes?: string
          phonetic?: string
          productive_successes?: number
          repetitions?: number
          status?: Database["public"]["Enums"]["vocab_status"]
          suspended_at?: string | null
          synonyms?: string[]
          updated_at?: string
          user_id: string
          word: string
          word_family?: string[]
          word_type?: Database["public"]["Enums"]["word_type"]
        }
        Update: {
          collocations?: string[]
          created_at?: string
          ease_factor?: number
          example?: string
          folder_id?: string | null
          id?: string
          import_batch_id?: string | null
          interval_days?: number
          lapse_interval_days?: number
          lapses?: number
          last_reviewed_at?: string | null
          level?: string
          meaning?: string
          next_review_at?: string
          notes?: string
          phonetic?: string
          productive_successes?: number
          repetitions?: number
          status?: Database["public"]["Enums"]["vocab_status"]
          suspended_at?: string | null
          synonyms?: string[]
          updated_at?: string
          user_id?: string
          word?: string
          word_family?: string[]
          word_type?: Database["public"]["Enums"]["word_type"]
        }
        Relationships: [
          {
            foreignKeyName: "vocabularies_folder_same_owner_fk"
            columns: ["folder_id", "user_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      vocabulary_import_batches: {
        Row: {
          id: string
          user_id: string
          file_name: string
          word_count: number
          created_folder_ids: string[]
          created_at: string
          deleted_at: string | null
        }
        Insert: {
          id?: string
          user_id: string
          file_name: string
          word_count: number
          created_folder_ids?: string[]
          created_at?: string
          deleted_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string
          file_name?: string
          word_count?: number
          created_folder_ids?: string[]
          created_at?: string
          deleted_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      grammar_request: { Args: { op: string; p: Json; tz: string }; Returns: Json }
      activity_summary_v2: Database['public']['Functions']['activity_summary']
      learning_rewards_v2: {
        Args: { p_timezone: string; p_goal: number }
        Returns: (Database['public']['Functions']['learning_rewards']['Returns'][number] & { grammar_total: number; grammar_today: number })[]
      }
      reschedule_reviews: {
        Args: { p_changes: Json }
        Returns: number
      }
      learning_rewards: {
        Args: { p_timezone: string; p_goal: number }
        Returns: {
          challenge_ids: string[]
          total_credits: number
          today_credits: number
          best_quiz_day: number
          active_days: number
        }[]
      }
      activity_summary: {
        Args: { p_timezone: string }
        Returns: {
          current_streak: number
          best_streak: number
          last_active_date: string
          answers_today: number
          reviews_today: number
          new_today: number
          due_now: number
        }[]
      }
      create_vocabulary_import_batch: {
        Args: { p_file_name: string; p_vocabulary_rows: Json; p_created_folders?: Json }
        Returns: Database["public"]["Tables"]["vocabulary_import_batches"]["Row"]
      }
      delete_vocabulary_import_batch: {
        Args: { p_batch_id: string }
        Returns: Json
      }
      publish_collection_safe: Database["public"]["Functions"]["publish_collection"]
      publish_collection: {
        Args: {
          p_author_avatar: string | null
          p_author_name: string
          p_description: string
          p_folder_id: string
          p_level: string
          p_tags: string[]
          p_title: string
          p_visibility: Database["public"]["Enums"]["collection_visibility"]
        }
        Returns: Database["public"]["Tables"]["collections"]["Row"]
        SetofOptions: {
          from: "*"
          to: "collections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      subscribe_to_collection: {
        Args: { p_collection_id: string }
        Returns: Json
      }
      sync_subscription: {
        Args: { p_collection_id: string }
        Returns: Json
      }
      list_collections: {
        Args: { p_level?: string | null; p_limit?: number; p_offset?: number; p_search?: string | null; p_sort?: string }
        Returns: {
          id: string
          owner_id: string
          title: string
          description: string
          level: string
          tags: string[]
          word_count: number
          subscriber_count: number
          version: number
          published_at: string | null
          author_name: string | null
          author_avatar: string | null
          is_owner: boolean
          is_subscribed: boolean
        }[]
      }
      get_collection: {
        Args: { p_collection_id: string }
        Returns: {
          id: string
          owner_id: string
          title: string
          description: string
          level: string
          tags: string[]
          visibility: Database["public"]["Enums"]["collection_visibility"]
          word_count: number
          subscriber_count: number
          version: number
          published_at: string | null
          author_name: string | null
          author_avatar: string | null
          is_owner: boolean
          is_subscribed: boolean
          synced_version: number | null
        }[]
      }
      get_collection_words: {
        Args: { p_collection_id: string; p_limit?: number }
        Returns: {
          position: number
          word: string
          meaning: string
          word_type: Database["public"]["Enums"]["word_type"]
          phonetic: string
          level: string
          example: string
          notes: string
          collocations: string[]
          word_family: string[]
          synonyms: string[]
        }[]
      }
      list_my_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: {
          collection_id: string
          local_folder_id: string | null
          synced_version: number
          last_synced_at: string
          title: string
          author_name: string | null
          author_avatar: string | null
          version: number
          word_count: number
          is_available: boolean
        }[]
      }
      report_collection: {
        Args: { p_collection_id: string; p_details?: string; p_reason: string }
        Returns: undefined
      }
      save_quiz_once: {
        Args: {
          p_attempt_id: string
          p_folder_ids: string[]
          p_quiz_source: string
          p_quiz_format: string
          p_answers: Json
          p_reviews: Json
        }
        Returns: Database["public"]["Tables"]["quiz_results"]["Row"]
      }
      record_quiz_attempt: {
        Args: {
          p_apply_reviews: boolean
          p_correct_count: number
          p_folder_ids?: string[]
          p_mistakes?: Json
          p_reviews?: Json
          p_quiz_format: string
          p_quiz_source: string
          p_score_percent: number
          p_total_questions: number
          p_wrong_count: number
        }
        Returns: {
          correct_count: number
          created_at: string
          id: string
          quiz_format: string | null
          quiz_source: string | null
          score_percent: number
          total_questions: number
          user_id: string
          wrong_count: number
        }
        SetofOptions: {
          from: "*"
          to: "quiz_results"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_vocabulary_review: {
        Args: {
          p_card_mode?: string | null
          p_rating: Database["public"]["Enums"]["review_rating"]
          p_relearn?: boolean
          p_source?: string
          p_vocabulary_id: string
        }
        Returns: Database["public"]["Tables"]["vocabularies"]["Row"]
        SetofOptions: {
          from: "*"
          to: "vocabularies"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_vocabulary_suspended: {
        Args: { p_suspended: boolean; p_vocabulary_id: string }
        Returns: Database["public"]["Tables"]["vocabularies"]["Row"]
        SetofOptions: {
          from: "*"
          to: "vocabularies"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      weak_word_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          vocabulary_id: string
          recent_lapses: number
          good_streak_since_lapse: number
          open_mistakes: number
        }[]
      }
      review_retention_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket: string
          reviews: number
          remembered: number
        }[]
      }
      start_study_session: {
        Args: { p_vocabulary_ids: string[]; p_practice_only?: boolean }
        Returns: Database["public"]["Tables"]["study_sessions"]["Row"]
        SetofOptions: {
          from: "study_sessions"
          to: "study_sessions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_study_session_review: {
        Args: {
          p_card_mode?: string | null
          p_expected_index?: number
          p_rating: Database["public"]["Enums"]["review_rating"]
          p_session_id: string
          p_vocabulary_id: string
        }
        Returns: Database["public"]["Tables"]["study_sessions"]["Row"]
        SetofOptions: {
          from: "study_sessions"
          to: "study_sessions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      collection_visibility: "private" | "unlisted" | "public"
      review_rating: "forgot" | "hard" | "good" | "easy"
      vocab_status: "new" | "learning" | "mastered"
      word_type:
        | "noun"
        | "verb"
        | "adjective"
        | "adverb"
        | "phrase"
        | "idiom"
        | "other"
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
    Enums: {
      collection_visibility: ["private", "unlisted", "public"],
      review_rating: ["forgot", "hard", "good", "easy"],
      vocab_status: ["new", "learning", "mastered"],
      word_type: [
        "noun",
        "verb",
        "adjective",
        "adverb",
        "phrase",
        "idiom",
        "other",
      ],
    },
  },
} as const

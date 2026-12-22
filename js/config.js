/*
 * Module: Public Supabase Runtime Configuration
 * Exposes the Supabase project URL, publishable anonymous key, active
 * environment label, chat feature switch, and schema version on
 * window.TLP_CONFIG so static HTML pages can connect without a build tool.
 * All table security relies on PostgreSQL Row Level Security policies.
 */

/*
 * Runtime configuration shared by every page. * This object is plain data on window so non module scripts loaded with * <script> tags can read it before the app boots. Only the Supabase URL and * the publishable (anon) key live here: both are safe to expose because * row level security in the database is what actually protects data. * The service role key must never be added to this file. */
window.TLP_CONFIG = {

  // Base URL of the Supabase project; the client derives /rest/v1, /auth/v1 etc.
  SUPABASE_URL: 'https://gkycmrivyqxknvkgdffr.supabase.co',


  // Publishable key used for anonymous auth and the public REST endpoints.
  // Security relies on Supabase RLS policies, not on hiding this value.
  SUPABASE_ANON_KEY: 'sb_publishable_VyRFIAPrfv2_Pip2DzUjog_GkPfz1Vr',


  // Labels the running deployment; useful in diagnostics and support reports.
  ENVIRONMENT: 'production',


  /*
 * Master switch for the in game chat. Chat code checks this flag so the * feature can be disabled without removing markup or the backend tables. */
  CHAT_ENABLED: true,


  // Version of the local progress format. Bump when the stored shape changes
  // so migration code can recognise and upgrade older browser data.
  SCHEMA_VERSION: '2.1.0'
};

// Public browser configuration. RLS and Supabase Auth protect the data.
// Never put a service_role or secret key in frontend code.
export const SUPABASE_URL = "https://idzsxjrekfijvzaxrzyg.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable__Pf-RbUAWPQmx0ypOYAISQ_T5pWAYhn";

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

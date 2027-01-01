/* Where shared scores live. Both values are public by design: they ship with the page.
   Only ever put the publishable (or legacy "anon") key here, never the secret or service_role key.
   Left empty, the page saves to each visitor's own browser. */
globalThis.DUEL_CONFIG = {
  url: '', // https://your-project.supabase.co
  key: '', // sb_publishable_...
};

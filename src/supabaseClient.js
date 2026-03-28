import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://wsidfwjrqonjknurpxiu.supabase.co'
const supabaseKey = 'sb_publishable_Vc3sSnWUfVsDP9o3lafo8Q_8cltQ--B'

export const supabase = createClient(supabaseUrl, supabaseKey)

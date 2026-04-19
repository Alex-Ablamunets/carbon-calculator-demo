import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://wsidfwjrqonjknurpxiu.supabase.co'
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndzaWRmd2pycW9uamtudXJweGl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ0MDI3OTEsImV4cCI6MjA4OTk3ODc5MX0.7zRPS8xgM2F0OZnhg0oAzv-ypO1xmqeey7a6Fy6C8Aw'

export const supabase = createClient(supabaseUrl, supabaseKey)

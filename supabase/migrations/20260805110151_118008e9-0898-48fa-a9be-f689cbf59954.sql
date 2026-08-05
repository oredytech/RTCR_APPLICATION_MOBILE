GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO authenticated;
GRANT ALL ON public.chat_messages TO service_role;

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public chat read" ON public.chat_messages;
CREATE POLICY "public chat read" ON public.chat_messages FOR SELECT TO anon, authenticated USING (created_at > now() - interval '24 hours');

DROP POLICY IF EXISTS "public chat insert" ON public.chat_messages;
CREATE POLICY "public chat insert" ON public.chat_messages FOR INSERT TO anon, authenticated WITH CHECK (char_length(text) > 0 AND char_length(text) <= 500 AND char_length(name) <= 24);

DROP POLICY IF EXISTS "public chat update" ON public.chat_messages;
CREATE POLICY "public chat update" ON public.chat_messages FOR UPDATE TO anon, authenticated USING (created_at > now() - interval '24 hours') WITH CHECK (char_length(text) > 0 AND char_length(text) <= 500);

DROP POLICY IF EXISTS "public chat delete" ON public.chat_messages;
CREATE POLICY "public chat delete" ON public.chat_messages FOR DELETE TO anon, authenticated USING (created_at > now() - interval '24 hours');
-- Enforce access window for BOTH dated and undated opportunities of secondary projects.
ALTER POLICY extra_project_catalog ON public.opportunities USING (
 status = 'open'
 AND (deadline > now() OR (deadline IS NULL AND deadline_precision IN ('rolling','not_indicated')))
 AND (opens_at IS NULL OR opens_at <= now())
 AND verified_at IS NOT NULL
 AND EXISTS (
  SELECT 1 FROM public.subscriptions s
  WHERE s.user_id = (SELECT auth.uid())
    AND s.plan = 'estrategico'
    AND s.status = 'active'
    AND (s.access_until IS NULL OR s.access_until > now())
 )
 AND EXISTS (
  SELECT 1 FROM public.radar_projects p
  WHERE p.user_id = (SELECT auth.uid()) AND p.interests && opportunities.interests
 )
);
-- Normalize only already elapsed local trials. Preserve all deadlines and provider-managed accounts.
UPDATE public.subscriptions SET status = 'expired'
WHERE status = 'trial' AND provider_id IS NULL AND access_until <= now();

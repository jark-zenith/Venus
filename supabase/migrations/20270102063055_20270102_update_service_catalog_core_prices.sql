-- Keep the production service catalogue's Core starting prices aligned with the
-- public project-catalog fallback. Growth and Advanced package prices are unchanged.
DO $$
DECLARE
  matched_services integer;
BEGIN
  SELECT count(*) INTO matched_services
  FROM public.service_catalog
  WHERE is_active = true
    AND service_key IN (
      'website','ecommerce','web-app','mobile-app','branding','ui-ux',
      'ai','marketing-seo','it-support','cloud-devops','security'
    );

  -- Production has all 11 rows. A fresh local/PGlite database may have none
  -- because the live catalogue is provisioned separately; allow that no-op.
  IF matched_services NOT IN (0, 11) THEN
    RAISE EXCEPTION 'Expected either 0 or 11 active service rows for approved pricing; found %', matched_services;
  END IF;

  IF matched_services = 11 AND EXISTS (
    SELECT 1
    FROM public.service_catalog AS catalog
    WHERE catalog.is_active = true
      AND catalog.service_key IN (
        'website','ecommerce','web-app','mobile-app','branding','ui-ux',
        'ai','marketing-seo','it-support','cloud-devops','security'
      )
      AND (
        jsonb_typeof(catalog.packages) <> 'array'
        OR NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements(catalog.packages) AS pkg
          WHERE pkg ->> 'name' = 'Core'
        )
      )
  ) THEN
    RAISE EXCEPTION 'One or more active service rows has no Core package; no prices updated';
  END IF;
END $$;

WITH new_core(service_key, price_kes) AS (
  VALUES
    ('website', 15000),
    ('ecommerce', 35000),
    ('web-app', 60000),
    ('mobile-app', 100000),
    ('branding', 5000),
    ('ui-ux', 15000),
    ('ai', 20000),
    ('marketing-seo', 8000),
    ('it-support', 3000),
    ('cloud-devops', 10000),
    ('security', 10000)
)
UPDATE public.service_catalog AS catalog
SET packages = (
      SELECT jsonb_agg(
        CASE
          WHEN pkg ->> 'name' = 'Core'
            THEN jsonb_set(pkg, '{price_kes}', to_jsonb(new_core.price_kes), false)
          ELSE pkg
        END
        ORDER BY ordinality
      )
      FROM jsonb_array_elements(catalog.packages) WITH ORDINALITY AS items(pkg, ordinality)
    ),
    updated_at = now()
FROM new_core
WHERE catalog.service_key = new_core.service_key
  AND catalog.is_active = true;

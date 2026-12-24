import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, CardContent, EmptyState, Field, IconPlus, IconRefresh, IconTrash, Input, LoadingBlock, PageHeader, Select, Textarea, useToast } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { getSupabase } from "@/lib/supabase";
import { RequireOwner } from "../shared/access";

type ProductCondition = "new" | "refurbished" | "used" | "confirm";
interface ProductRow {
  id: string; slug: string; title: string; category: string; brand: string | null; model: string | null;
  description: string; specifications: string[]; condition: ProductCondition; image_url: string | null;
  venus_price_kes: number | null; price_checked_at: string | null; availability_note: string; warranty_note: string | null;
  is_published: boolean; sort_order: number;
}
interface PriceSourceRow { id: string; product_id: string; retailer_name: string; price_kes: number; source_url: string; checked_at: string; }
interface SourceDraft { retailer_name: string; price_kes: string; source_url: string; checked_at: string; }
interface ProductDraft {
  id?: string; slug: string; title: string; category: string; brand: string; model: string; description: string;
  specifications: string; condition: ProductCondition; image_url: string; availability_note: string; warranty_note: string;
  is_published: boolean; sort_order: string; sources: SourceDraft[];
}
const DEFAULT_AVAILABILITY = "Availability is confirmed with the supplier after you request a quotation.";
const EMPTY_SOURCE: SourceDraft = { retailer_name: "", price_kes: "", source_url: "", checked_at: "" };
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function emptyDraft(sort: number): ProductDraft {
  return { slug: "", title: "", category: "Phones", brand: "", model: "", description: "", specifications: "",
    condition: "confirm", image_url: "", availability_note: DEFAULT_AVAILABILITY, warranty_note: "",
    is_published: false, sort_order: String(sort), sources: [{ ...EMPTY_SOURCE }, { ...EMPTY_SOURCE }, { ...EMPTY_SOURCE }] };
}
function draftFromProduct(product: ProductRow, sources: PriceSourceRow[]): ProductDraft {
  const rows = sources.filter((source) => source.product_id === product.id).slice(0, 5).map((source) => ({
    retailer_name: source.retailer_name, price_kes: String(source.price_kes), source_url: source.source_url, checked_at: source.checked_at,
  }));
  while (rows.length < 3) rows.push({ ...EMPTY_SOURCE });
  return { id: product.id, slug: product.slug, title: product.title, category: product.category, brand: product.brand ?? "",
    model: product.model ?? "", description: product.description, specifications: (product.specifications ?? []).join("\n"),
    condition: product.condition, image_url: product.image_url ?? "", availability_note: product.availability_note,
    warranty_note: product.warranty_note ?? "", is_published: product.is_published, sort_order: String(product.sort_order), sources: rows };
}

function ProductManager() {
  const toast = useToast();
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [sources, setSources] = useState<PriceSourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<ProductDraft | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const client = await getSupabase();
      const [productResult, sourceResult] = await Promise.all([
        client.from("shop_products").select("id,slug,title,category,brand,model,description,specifications,condition,image_url,venus_price_kes,price_checked_at,availability_note,warranty_note,is_published,sort_order").order("sort_order", { ascending: true }),
        client.from("shop_product_price_sources").select("id,product_id,retailer_name,price_kes,source_url,checked_at").order("checked_at", { ascending: false }),
      ]);
      if (productResult.error) throw productResult.error;
      if (sourceResult.error) throw sourceResult.error;
      setProducts((productResult.data ?? []) as ProductRow[]);
      setSources((sourceResult.data ?? []) as PriceSourceRow[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The shop catalogue could not be loaded.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const sourceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    sources.forEach((source) => counts.set(source.product_id, (counts.get(source.product_id) ?? 0) + 1));
    return counts;
  }, [sources]);
  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? products.filter((product) => [product.title, product.slug, product.category, product.brand, product.model].filter(Boolean).join(" ").toLowerCase().includes(needle)) : products;
  }, [products, query]);
  const nextSort = products.reduce((max, product) => Math.max(max, product.sort_order), 0) + 10;

  const openNew = () => { setDraft(emptyDraft(nextSort)); setImageFile(null); setFailure(null); };
  const openEdit = (product: ProductRow) => { setDraft(draftFromProduct(product, sources)); setImageFile(null); setFailure(null); };
  const closeEditor = () => { setDraft(null); setImageFile(null); setFailure(null); };
  const setField = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) => setDraft((current) => current ? { ...current, [key]: value } : current);
  const setSourceField = (index: number, key: keyof SourceDraft, value: string) => setDraft((current) => current ? {
    ...current, sources: current.sources.map((source, position) => position === index ? { ...source, [key]: value } : source),
  } : current);
  const addSource = () => setDraft((current) => current && current.sources.length < 5 ? { ...current, sources: [...current.sources, { ...EMPTY_SOURCE }] } : current);
  const removeSource = (index: number) => setDraft((current) => current ? { ...current, sources: current.sources.filter((_, position) => position !== index) } : current);

  const populatedSources = draft?.sources.filter((source) => source.retailer_name.trim() || source.price_kes.trim() || source.source_url.trim()) ?? [];
  const validSources = populatedSources.filter((source) => source.retailer_name.trim().length >= 2 && Number.isInteger(Number(source.price_kes)) && Number(source.price_kes) > 0 && /^https:\/\//i.test(source.source_url.trim()));
  const average = validSources.length >= 3 && validSources.length === populatedSources.length
    ? validSources.reduce((sum, source) => sum + Number(source.price_kes), 0) / validSources.length : null;
  const previewPrice = average === null ? null : Math.round((average * 1.05) / 50) * 50;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || saving) return;
    setFailure(null);
    const slug = draft.slug.trim();
    const title = draft.title.trim();
    const category = draft.category.trim();
    const sortOrder = Number(draft.sort_order);
    const populated = draft.sources.filter((source) => source.retailer_name.trim() || source.price_kes.trim() || source.source_url.trim());
    const invalidSource = populated.some((source) => source.retailer_name.trim().length < 2 || !Number.isInteger(Number(source.price_kes)) || Number(source.price_kes) <= 0 || !/^https:\/\//i.test(source.source_url.trim()));
    if (!SLUG_PATTERN.test(slug)) { setFailure("Use a lowercase product slug with letters, numbers and hyphens."); return; }
    if (title.length < 2 || category.length < 2) { setFailure("Enter a product title and category."); return; }
    if (!Number.isInteger(sortOrder)) { setFailure("Sort order must be a whole number."); return; }
    if (populated.length > 5) { setFailure("Use no more than five comparison sources."); return; }
    if (invalidSource) { setFailure("Complete every comparison row with a retailer, positive KES price and HTTPS product link, or clear the row."); return; }
    if (draft.is_published && !draft.image_url.trim() && !imageFile) { setFailure("Upload a product image before publishing it."); return; }
    if (imageFile && (!["image/jpeg", "image/png", "image/webp"].includes(imageFile.type) || imageFile.size > 5 * 1024 * 1024)) {
      setFailure("Use a JPEG, PNG or WebP image no larger than 5 MB."); return;
    }
    setSaving(true);
    try {
      const client = await getSupabase();
      let imageUrl = draft.image_url.trim();
      if (imageFile) {
        const extension = imageFile.type === "image/png" ? "png" : imageFile.type === "image/webp" ? "webp" : "jpg";
        const objectPath = "products/" + slug + "." + extension;
        const { error: uploadError } = await client.storage.from("shop-product-images").upload(objectPath, imageFile, { cacheControl: "31536000", contentType: imageFile.type, upsert: true });
        if (uploadError) throw uploadError;
        imageUrl = client.storage.from("shop-product-images").getPublicUrl(objectPath).data.publicUrl;
      }
      const productPayload = {
        slug, title, category, brand: draft.brand.trim(), model: draft.model.trim(), description: draft.description.trim(),
        specifications: draft.specifications.split("\n").map((value) => value.trim()).filter(Boolean),
        condition: draft.condition, image_url: imageUrl, availability_note: draft.availability_note.trim() || DEFAULT_AVAILABILITY,
        warranty_note: draft.warranty_note.trim(), is_published: draft.is_published, sort_order: sortOrder,
      };
      const sourcePayload = populated.map((source) => ({
        retailer_name: source.retailer_name.trim(), price_kes: Number(source.price_kes), source_url: source.source_url.trim(),
        checked_at: source.checked_at || new Date().toISOString(),
      }));
      const { data, error: saveError } = await client.rpc("admin_save_shop_product", { p_product: productPayload, p_sources: sourcePayload });
      if (saveError) throw saveError;
      const result = data as { venus_price_kes?: number | null } | null;
      const priceMessage = result?.venus_price_kes ? " Venus price: " + formatKES(result.venus_price_kes) + "." : " Add at least three comparable listings to calculate a Venus price.";
      toast("Product saved." + priceMessage, "success");
      setDraft(null); setImageFile(null); await refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The product could not be saved.");
    } finally { setSaving(false); }
  };

  return (
    <div className="grid gap-6">
      <PageHeader eyebrow="SaaS workspace" title="Shop products" description="Manage electronics listings, product photos and source-backed KES pricing."
        actions={<><Button variant="secondary" size="sm" loading={loading} onClick={() => void refresh()}><IconRefresh size={16} /> Refresh</Button><Button size="sm" onClick={openNew}><IconPlus size={16} /> Add product</Button></>} />
      <Alert tone="info" title="Venus product pricing rule">Record at least three comparable Kenyan retail listings. Venus calculates the average, adds 5%, and rounds to the nearest KSh 50. Delivery is quoted separately. Fewer than three sources leaves the product without a Venus price.</Alert>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardContent><p className="text-xs text-mut">Products</p><p className="mt-1 text-2xl font-semibold text-ink">{products.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs text-mut">Published</p><p className="mt-1 text-2xl font-semibold text-ink">{products.filter((product) => product.is_published).length}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs text-mut">Priced with 3+ sources</p><p className="mt-1 text-2xl font-semibold text-ink">{products.filter((product) => product.venus_price_kes !== null).length}</p></CardContent></Card>
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <Card><CardContent className="grid gap-4">
          <div><h2 className="text-base font-semibold text-ink">Product catalogue</h2><p className="mt-1 text-xs text-mut">{products.length} products · select a product to edit it.</p></div>
          <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products" aria-label="Search products" />
          {loading && !products.length ? <LoadingBlock label="Loading shop products" rows={5} /> : filteredProducts.length ? (
            <div className="grid gap-2">{filteredProducts.map((product) => (
              <button key={product.id} type="button" onClick={() => openEdit(product)} className="flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left transition-colors hover:bg-card">
                {product.image_url ? <img src={product.image_url} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg bg-card object-contain p-1" /> : <div className="grid size-16 shrink-0 place-items-center rounded-lg bg-card text-xs text-mut">No image</div>}
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-ink">{product.title}</span><span className="mt-0.5 block truncate text-xs text-mut">{product.category} · {sourceCounts.get(product.id) ?? 0} sources</span><span className="mt-1 block text-xs font-semibold text-ink">{product.venus_price_kes === null ? "Price pending" : formatKES(product.venus_price_kes)}</span></span>
                <Badge tone={product.is_published ? "success" : "warning"}>{product.is_published ? "Published" : "Hidden"}</Badge>
              </button>
            ))}</div>
          ) : <EmptyState title="No matching products">Try another search term.</EmptyState>}
        </CardContent></Card>
        <Card><CardContent>
          {!draft ? <EmptyState title="Choose a product to edit" action={<Button onClick={openNew}><IconPlus size={16} /> Add product</Button>}>Upload its photo, update availability and record retailer prices here.</EmptyState> : (
            <form onSubmit={save} className="grid gap-5">
              <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-ink">{draft.id ? "Edit product" : "Add product"}</h2><p className="mt-1 text-xs text-mut">Product changes are saved to the live shop catalogue.</p></div><Button type="button" variant="ghost" size="sm" onClick={closeEditor}>Close</Button></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Product title">{({ id }) => <Input id={id} value={draft.title} onChange={(event) => setField("title", event.target.value)} maxLength={160} required />}</Field>
                <Field label="Product slug">{({ id }) => <Input id={id} value={draft.slug} onChange={(event) => setField("slug", event.target.value.toLowerCase())} disabled={Boolean(draft.id)} maxLength={100} required />}</Field>
                <Field label="Category">{({ id }) => <Input id={id} value={draft.category} onChange={(event) => setField("category", event.target.value)} maxLength={80} required />}</Field>
                <Field label="Brand" optional>{({ id }) => <Input id={id} value={draft.brand} onChange={(event) => setField("brand", event.target.value)} maxLength={100} />}</Field>
                <Field label="Model" optional>{({ id }) => <Input id={id} value={draft.model} onChange={(event) => setField("model", event.target.value)} maxLength={120} />}</Field>
                <Field label="Condition">{({ id }) => <Select id={id} value={draft.condition} onChange={(event) => setField("condition", event.target.value as ProductCondition)}><option value="confirm">Confirm in quotation</option><option value="new">New</option><option value="refurbished">Refurbished</option><option value="used">Used</option></Select>}</Field>
              </div>
              <Field label="Description">{({ id }) => <Textarea id={id} rows={3} value={draft.description} onChange={(event) => setField("description", event.target.value)} maxLength={1200} />}</Field>
              <Field label="Specifications" optional>{({ id }) => <Textarea id={id} rows={3} value={draft.specifications} onChange={(event) => setField("specifications", event.target.value)} placeholder="One specification per line" />}</Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Availability note">{({ id }) => <Input id={id} value={draft.availability_note} onChange={(event) => setField("availability_note", event.target.value)} maxLength={240} />}</Field>
                <Field label="Warranty note" optional>{({ id }) => <Input id={id} value={draft.warranty_note} onChange={(event) => setField("warranty_note", event.target.value)} maxLength={240} />}</Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Visibility">{({ id }) => <Select id={id} value={draft.is_published ? "published" : "hidden"} onChange={(event) => setField("is_published", event.target.value === "published")}><option value="published">Published in shop</option><option value="hidden">Hidden from shop</option></Select>}</Field>
                <Field label="Sort order">{({ id }) => <Input id={id} type="number" step="1" value={draft.sort_order} onChange={(event) => setField("sort_order", event.target.value)} />}</Field>
              </div>
              <div className="grid gap-3 rounded-xl border border-line p-4">
                <div><p className="text-sm font-semibold text-ink">Product photo</p><p className="mt-1 text-xs text-mut">JPEG, PNG or WebP · maximum 5 MB. Images are stored in Venus Storage.</p></div>
                {draft.image_url ? <img src={draft.image_url} alt="Current product" className="h-36 w-full rounded-lg bg-card object-contain p-2" /> : null}
                <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImageFile(event.target.files?.[0] ?? null)} />
                {imageFile ? <p className="text-xs text-mut">Selected: {imageFile.name}</p> : null}
              </div>
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-ink">Retail price comparisons</h3><p className="mt-1 text-xs text-mut">Add 3–5 comparable Kenyan retailer listings.</p></div><Button type="button" variant="secondary" size="sm" disabled={draft.sources.length >= 5} onClick={addSource}><IconPlus size={15} /> Add source</Button></div>
                {draft.sources.map((source, index) => (
                  <div key={index} className="grid gap-3 rounded-xl border border-line p-3">
                    <div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold text-mut">SOURCE {index + 1}</p>{draft.sources.length > 1 ? <Button type="button" variant="ghost" size="sm" onClick={() => removeSource(index)}><IconTrash size={14} /> Remove</Button> : null}</div>
                    <div className="grid gap-3 sm:grid-cols-2"><Field label="Retailer">{({ id }) => <Input id={id} value={source.retailer_name} onChange={(event) => setSourceField(index, "retailer_name", event.target.value)} maxLength={100} />}</Field><Field label="Price (KES)">{({ id }) => <Input id={id} type="number" min="1" step="1" value={source.price_kes} onChange={(event) => setSourceField(index, "price_kes", event.target.value)} />}</Field></div>
                    <Field label="Product listing URL (HTTPS)">{({ id }) => <Input id={id} type="url" value={source.source_url} onChange={(event) => setSourceField(index, "source_url", event.target.value)} placeholder="https://retailer.example/product" />}</Field>
                  </div>
                ))}
                <Alert tone={previewPrice === null ? "warning" : "success"}>
                  {previewPrice === null ? validSources.length + " valid source(s). Add at least three to calculate a Venus price." : "Market average: " + formatKES(average as number) + " · Venus price after 5% and KSh 50 rounding: " + formatKES(previewPrice) + ". Delivery stays separate."}
                </Alert>
              </div>
              {failure ? <Alert tone="danger">{failure}</Alert> : null}
              <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" onClick={closeEditor}>Cancel</Button><Button type="submit" loading={saving}>Save product</Button></div>
            </form>
          )}
        </CardContent></Card>
      </div>
    </div>
  );
}

export default function ProductsPage() {
  return <RequireOwner><ProductManager /></RequireOwner>;
}

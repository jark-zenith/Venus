import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, CardContent, PageHeader, useToast } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { RequireOwner } from "../shared/access";

type Item = { id:string; title:string; category:string; description:string; media_type:"image"|"video"|"poster"; media_path:string|null; poster_path:string|null; destination_url:string; cta_label:string; is_active:boolean; display_order:number; duration_seconds:number; is_sponsored:boolean; sponsor_name:string|null };
type Draft = { title:string; category:string; description:string; media_type:Item["media_type"]; destination_url:string; cta_label:string; is_active:boolean; display_order:number; duration_seconds:number; is_sponsored:boolean; sponsor_name:string };
const empty: Draft = { title:"",category:"VENUS",description:"",media_type:"image",destination_url:"/",cta_label:"Explore",is_active:true,display_order:0,duration_seconds:5,is_sponsored:false,sponsor_name:"" };

export default function ShowcasePage() { return <RequireOwner what="Homepage showcase"><ShowcaseManager /></RequireOwner>; }

function ShowcaseManager() {
  const toast=useToast();
  const [items,setItems]=useState<Item[]>([]);
  const [draft,setDraft]=useState<Draft>({...empty});
  const [editing,setEditing]=useState<string|null>(null);
  const [media,setMedia]=useState<File|null>(null);
  const [poster,setPoster]=useState<File|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const load=async()=>{setLoading(true);try{const client=await getSupabase();const {data,error}=await client.from("hero_showcase_items").select("*").order("display_order",{ascending:true});if(error)throw error;setItems((data??[]) as Item[]);}catch(cause){setError(cause instanceof Error?cause.message:"Could not load showcase items.");}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  const set=(key:keyof typeof empty,value:string|boolean|number)=>setDraft(current=>({...current,[key]:value}) as Draft);
  const upload=async(file:File)=>{if(file.size>50*1024*1024)throw new Error("Showcase media must be 50 MB or smaller.");const client=await getSupabase();const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100);const path="items/"+crypto.randomUUID()+"-"+safe;const {error}=await client.storage.from("hero-showcase").upload(path,file,{upsert:false,contentType:file.type});if(error)throw error;return path;};
  async function save(event:FormEvent){event.preventDefault();setSaving(true);setError("");const newPaths:string[]=[];try{
    if(draft.is_sponsored&&!draft.sponsor_name.trim())throw new Error("Enter the sponsor or business name for a paid placement.");
    const existing=editing?items.find(item=>item.id===editing):null;
    if(existing&&existing.media_type!==draft.media_type&&!media)throw new Error("Upload a new media file when changing the media type.");
    const client=await getSupabase();let mediaPath:string|null=null,posterPath:string|null=null;
    if(media){mediaPath=await upload(media);newPaths.push(mediaPath);}
    if(poster){posterPath=await upload(poster);newPaths.push(posterPath);}
    const payload={title:draft.title.trim(),category:draft.category.trim(),description:draft.description.trim(),media_type:draft.media_type,destination_url:draft.destination_url.trim(),cta_label:draft.cta_label.trim(),is_active:draft.is_active,display_order:Number(draft.display_order)||0,duration_seconds:Number(draft.duration_seconds)||5,is_sponsored:draft.is_sponsored,sponsor_name:draft.is_sponsored?draft.sponsor_name.trim()||null:null,...(mediaPath?{media_path:mediaPath}:{}),...(posterPath?{poster_path:posterPath}:{})};
    if(editing){const {error}=await client.from("hero_showcase_items").update(payload).eq("id",editing);if(error)throw error;}
    else {const {data:auth}=await client.auth.getUser();const {error}=await client.from("hero_showcase_items").insert({...payload,created_by:auth.user?.id});if(error)throw error;}
    toast(editing?"Showcase item updated.":"Showcase item added.","success");setDraft({...empty});setEditing(null);setMedia(null);setPoster(null);await load();
  }catch(cause){if(newPaths.length){const client=await getSupabase();await client.storage.from("hero-showcase").remove(newPaths);}setError(cause instanceof Error?cause.message:"Could not save this showcase item.");}finally{setSaving(false);}}
  function edit(item:Item){setEditing(item.id);setDraft({title:item.title,category:item.category,description:item.description,media_type:item.media_type,destination_url:item.destination_url,cta_label:item.cta_label,is_active:item.is_active,display_order:item.display_order,duration_seconds:item.duration_seconds,is_sponsored:item.is_sponsored,sponsor_name:item.sponsor_name??""});setMedia(null);setPoster(null);}
  async function remove(item:Item){if(!window.confirm("Delete this homepage showcase item?"))return;const client=await getSupabase();const {error}=await client.from("hero_showcase_items").delete().eq("id",item.id);if(error){setError(error.message);return;}const paths=[item.media_path,item.poster_path].filter(Boolean) as string[];if(paths.length)await client.storage.from("hero-showcase").remove(paths);toast("Showcase item deleted.","success");await load();}
  async function toggle(item:Item){const client=await getSupabase();const {error}=await client.from("hero_showcase_items").update({is_active:!item.is_active}).eq("id",item.id);if(error){setError(error.message);return;}await load();}
  async function move(item:Item,delta:number){const ordered=[...items].sort((a,b)=>a.display_order-b.display_order);const i=ordered.findIndex(row=>row.id===item.id),j=i+delta;if(j<0||j>=ordered.length)return;const a=ordered[i],b=ordered[j];const client=await getSupabase();const first=await client.from("hero_showcase_items").update({display_order:b.display_order}).eq("id",a.id);if(first.error){setError(first.error.message);return;}const second=await client.from("hero_showcase_items").update({display_order:a.display_order}).eq("id",b.id);if(second.error){setError(second.error.message);return;}await load();}
  return <div className="grid gap-6"><PageHeader eyebrow="Storefront controls" title="Homepage showcase" description="Manage the rotating homepage posters, video previews, destinations, sponsor labels, visibility and order. Active items rotate using their configured duration." />
    <Card><CardContent className="p-5 sm:p-7"><form onSubmit={event=>void save(event)} className="grid gap-4">
      <h2 className="text-lg font-semibold text-ink">{editing?"Edit showcase item":"Add showcase item"}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm text-ink">Title<input required maxLength={160} value={draft.title} onChange={e=>set("title",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm text-ink">Category / label<input required value={draft.category} onChange={e=>set("category",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm text-ink">Media type<select value={draft.media_type} onChange={e=>set("media_type",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5"><option value="image">Image</option><option value="poster">Poster</option><option value="video">Video</option></select></label>
        <label className="grid gap-1.5 text-sm text-ink">Destination URL<input required value={draft.destination_url} onChange={e=>set("destination_url",e.target.value)} placeholder="/services or https://..." className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm text-ink">Button label<input required maxLength={48} value={draft.cta_label} onChange={e=>set("cta_label",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm text-ink">Display order<input type="number" value={draft.display_order} onChange={e=>set("display_order",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm text-ink">Display duration (seconds)<input type="number" min="3" max="30" value={draft.duration_seconds} onChange={e=>set("duration_seconds",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm text-ink">Poster / image / video file<input type="file" accept={draft.media_type==="video"?"video/mp4,video/webm":"image/jpeg,image/png,image/webp"} onChange={e=>setMedia(e.target.files?.[0]??null)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
        {draft.media_type==="video"?<label className="grid gap-1.5 text-sm text-ink">Video poster image (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setPoster(e.target.files?.[0]??null)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>:null}
      </div>
      <label className="grid gap-1.5 text-sm text-ink">Description<textarea rows={4} maxLength={2000} value={draft.description} onChange={e=>set("description",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>
      <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={draft.is_active} onChange={e=>set("is_active",e.target.checked)} /> Active on homepage</label>
      <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={draft.is_sponsored} onChange={e=>set("is_sponsored",e.target.checked)} /> Sponsored placement / paid business advert</label>
      {draft.is_sponsored?<label className="grid gap-1.5 text-sm text-ink">Sponsor / business name<input value={draft.sponsor_name} onChange={e=>set("sponsor_name",e.target.value)} className="rounded-xl border border-line bg-card px-3 py-2.5" /></label>:null}
      {error?<p role="alert" className="text-sm text-danger">{error}</p>:null}
      <div className="flex flex-wrap gap-2"><Button type="submit" loading={saving}>{editing?"Save changes":"Add to showcase"}</Button>{editing?<Button type="button" variant="secondary" onClick={()=>{setEditing(null);setDraft({...empty});setMedia(null);setPoster(null);}}>Cancel edit</Button>:null}</div>
    </form></CardContent></Card>
    <section className="grid gap-3"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-ink">Showcase library</h2><Button size="sm" variant="secondary" onClick={()=>void load()} loading={loading}>Refresh</Button></div>
      {loading?<p className="text-sm text-mut">Loading showcase items…</p>:items.length?items.map((item,index)=><Card key={item.id}><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="text-ink">{item.title}</strong><span className="rounded-full border border-line px-2 py-0.5 text-xs text-mut">{item.category}</span><span className="text-xs text-mut">{item.is_active?"Active":"Hidden"}</span>{item.is_sponsored?<span className="text-xs font-semibold text-acc">Sponsored · {item.sponsor_name||"Business"}</span>:null}</div><p className="mt-1 text-sm text-mut">{item.description||"No description"} · {item.duration_seconds}s · {item.destination_url}</p><p className="mt-1 text-xs text-mut">{item.media_type} · {item.media_path?"Media uploaded":"No media uploaded"}</p></div>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={index===0} onClick={()=>void move(item,-1)}>Move up</Button><Button size="sm" variant="secondary" disabled={index===items.length-1} onClick={()=>void move(item,1)}>Move down</Button><Button size="sm" variant="secondary" onClick={()=>edit(item)}>Edit</Button><Button size="sm" variant="secondary" onClick={()=>void toggle(item)}>{item.is_active?"Hide":"Show"}</Button><Button size="sm" variant="danger" onClick={()=>void remove(item)}>Delete</Button></div>
      </CardContent></Card>):<p className="text-sm text-mut">No showcase items found.</p>}
    </section>
  </div>;
}

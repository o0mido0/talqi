-- =====================================================================
--  تلقي — إعداد قاعدة البيانات
--  آمن لو اشتغل أكتر من مرة. مش بيلمس أي جدول من جداول التطبيقات التانية.
-- =====================================================================

-- ---------- مين المشرف ----------
create table if not exists public.talqi_admins (
  email text primary key
);

insert into public.talqi_admins (email)
values ('midoabass145+talqi@gmail.com')
on conflict (email) do nothing;

create or replace function public.talqi_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.talqi_admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ---------- المنتجات ----------
create table if not exists public.talqi_products (
  id          text primary key,
  name        text not null,
  cat         text not null default 'home',
  price       numeric(10,2) not null default 0,
  old         numeric(10,2) not null default 0,
  img         text not null default '',
  descr       text not null default '',
  sample      boolean not null default false,
  available   boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- الطلبات ----------
create table if not exists public.talqi_orders (
  id          bigint generated always as identity primary key,
  name        text not null,
  phone       text not null,
  address     text not null,
  note        text not null default '',
  items       jsonb not null default '[]'::jsonb,
  total       numeric(10,2) not null default 0,
  status      text not null default 'new',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint talqi_orders_status_chk check (status in ('new','contacted','shipped','delivered','canceled'))
);

create index if not exists talqi_orders_created_idx on public.talqi_orders (created_at desc);
create index if not exists talqi_orders_status_idx  on public.talqi_orders (status);

-- ---------- الحماية ----------
alter table public.talqi_products enable row level security;
alter table public.talqi_orders   enable row level security;

drop policy if exists talqi_products_read_public on public.talqi_products;
create policy talqi_products_read_public on public.talqi_products
  for select to anon using (available = true);

drop policy if exists talqi_products_read_admin on public.talqi_products;
create policy talqi_products_read_admin on public.talqi_products
  for select to authenticated using (public.talqi_is_admin());

drop policy if exists talqi_products_write_admin on public.talqi_products;
create policy talqi_products_write_admin on public.talqi_products
  for all to authenticated using (public.talqi_is_admin()) with check (public.talqi_is_admin());

drop policy if exists talqi_orders_insert_public on public.talqi_orders;
create policy talqi_orders_insert_public on public.talqi_orders
  for insert to anon with check (
    status = 'new'
    and char_length(name) between 2 and 80
    and char_length(phone) between 8 and 20
    and char_length(address) between 5 and 300
    and total >= 0
    and jsonb_array_length(items) between 1 and 60
  );

drop policy if exists talqi_orders_read_admin on public.talqi_orders;
create policy talqi_orders_read_admin on public.talqi_orders
  for select to authenticated using (public.talqi_is_admin());

drop policy if exists talqi_orders_update_admin on public.talqi_orders;
create policy talqi_orders_update_admin on public.talqi_orders
  for update to authenticated using (public.talqi_is_admin()) with check (public.talqi_is_admin());

drop policy if exists talqi_orders_delete_admin on public.talqi_orders;
create policy talqi_orders_delete_admin on public.talqi_orders
  for delete to authenticated using (public.talqi_is_admin());

-- ---------- مخزن صور المنتجات ----------
insert into storage.buckets (id, name, public)
values ('talqi-products', 'talqi-products', true)
on conflict (id) do update set public = true;

drop policy if exists talqi_photos_read_public on storage.objects;
create policy talqi_photos_read_public on storage.objects
  for select to anon, authenticated using (bucket_id = 'talqi-products');

drop policy if exists talqi_photos_write_admin on storage.objects;
create policy talqi_photos_write_admin on storage.objects
  for insert to authenticated with check (bucket_id = 'talqi-products' and public.talqi_is_admin());

drop policy if exists talqi_photos_update_admin on storage.objects;
create policy talqi_photos_update_admin on storage.objects
  for update to authenticated using (bucket_id = 'talqi-products' and public.talqi_is_admin());

drop policy if exists talqi_photos_delete_admin on storage.objects;
create policy talqi_photos_delete_admin on storage.objects
  for delete to authenticated using (bucket_id = 'talqi-products' and public.talqi_is_admin());


-- ---------- المنتجات التجريبية ----------
insert into public.talqi_products (id,name,cat,price,old,img,descr,sample,available,sort) values
('drawer-organizer','منظّم أدراج قماشي 6 خانات','home',185,220,'p-drawer-organizer.jpg','بيتعلّق جوه الدولاب أو الكومود، وبيشيل الشرابات والأحزمة في مكان واحد. قماش سميك وشكل مرتب من غير مسامير.',true,true,0),
('melamine-set','طقم صحون ميلامين 12 قطعة','home',320,0,'p-melamine-set.jpg','خفيف ومايتكسرش، ومناسب للأكل اليومي والعزومات الصغيرة. 12 قطعة تكفي بيت من 4 أفراد.',true,true,1),
('spin-mop','ممسحة دوّارة بمقبض','home',240,0,'p-spin-mop.jpg','بتعصر نفسها من غير ما تنزل بإيدك في المية. المقبض طويل، فتنضيف البلاط بيبقى أسرع.',true,true,2),
('glass-jars','برطمانات تخزين 3 أحجام','home',95,0,'p-glass-jars.jpg','3 برطمانات بغطا محكم للتوابل والحبوب والبسكويت. بتتحط فوق بعضها وبتوفّر مكان في الدولاب.',true,true,3),
('usb-c-cable','كابل شحن سريع 2 متر','tech',75,95,'p-usb-c-cable.jpg','نوع C بطول 2 متر، يكفي للسرير أو الكنبة. الشحن سريع والطرف مش بيتهزّ بسرعة.',true,true,4),
('earbuds','سماعة بلوتوث للأذن','tech',450,0,'p-earbuds.jpg','بتشتغل حوالي 4 ساعات متواصلة، ومعاها علبة شحن صغيرة. صوت واضح في المكالمات.',true,true,5),
('car-holder','حامل موبايل للعربية','tech',120,0,'p-car-holder.jpg','بيتثبت على التابلوه أو فتحة التكييف، وبيشد الموبايل بإيد واحدة. مناسب لكل المقاسات.',true,true,6),
('charger-20w','شاحن سريع 20 واط','tech',210,0,'p-charger-20w.jpg','رأس شاحن صغير بمنفذ USB-C، بيشحن الموبايل بسرعة من غير ما يسخّن. بيشتغل على 220 فولت.',true,true,7),
('coconut-oil','زيت جوز هند طبيعي 250 مل','care',85,0,'p-coconut-oil.jpg','زيت خام من غير ريحة قوية، للشعر وللبشرة. البرطمان زجاج والكمية تكفي شهر تقريبًا.',true,true,8),
('brush-set','طقم فرش مكياج 12 قطعة','care',160,190,'p-brush-set.jpg','12 فرشاة ناعمة في شنطة صغيرة، لكل حاجة في الوش. الفرش بتتغسل وبتنشف بسرعة.',true,true,9),
('building-blocks','لعبة مكعبات تعليمية 60 قطعة','kids',145,0,'p-building-blocks.jpg','مكعبات بألوان وحروف، بتشغل الطفل وتساعده في التمييز بين الألوان. آمنة من غير حواف حادة.',true,true,10),
('coloring-kit','كراسة تلوين + ألوان خشبية','kids',65,0,'p-coloring-kit.jpg','كراسة 20 صفحة رسومات كبيرة مع 12 قلم خشبي. حاجة بسيطة تفرّح الطفل في البيت أو المدرسة.',true,true,11)
on conflict (id) do nothing;

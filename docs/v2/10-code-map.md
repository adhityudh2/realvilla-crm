[Indeks](README.md) · [Record](11-records.md) · [Offer dan uang](12-closing.md) · [Akses](13-privacy.md) · [Integrasi](14-runtime.md) · [Migrasi dan tes](15-migration.md)

# 10 — Peta perubahan kode v1 → v2

**Baseline.** Tautan menunjuk commit CRM `dc0b4b9` dan Web `521473a`. Potongan v1 diambil dari baris yang ditautkan, hanya indentasi luar yang dirapikan. Path dan simbol v2 adalah usulan. Potongan v2 berupa sketsa TypeScript, SQL atau pseudocode dengan dependensi terpilih, belum dipasang atau di-build. Bab 01–09 menjelaskan aturan produk, sedangkan 10–15 menjabarkan perubahan per jalur eksekusi.

## Mulai dari gejala

| Gejala | Titik keputusan v1 | Pengganti dan tes |
|---|---|---|
| Move Owner meminta alamat meski Property ada | [Detail.tsx L505–533](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/Detail.tsx#L505-L533) → [contacts.service.ts L587–628](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L587-L628) | [Guard per aksi dan aset](11-records.md), T05–T10 |
| Website offer langsung masuk perhitungan | [leads.service.ts L340–356](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L340-L356) → [deals.service.ts L347–386](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L347-L386) | [RecordOffer lalu AcceptOffer](12-closing.md), T20–T22 |
| Satu sale mengubah seluruh profil | [deals.ts L41–53](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/deals.ts#L41-L53) → [deals.service.ts L633–661](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L633-L661) | [CompleteSale per purchase dan listing](12-closing.md), T23–T25 |
| Komentar buyer masuk laporan | [shared.tsx L590–605](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/shared.tsx#L590-L605) → [calendar.service.ts L330–354](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/calendar.service.ts#L330-L354) → [owner-report.service.ts L141–151](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.service.ts#L141-L151) | [DTO terpisah sampai render](13-privacy.md), T19 |
| Data publik mengubah status CRM | [website-sync.service.ts L530–628](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L530-L628) | [Rekonsiliasi per field dan revision](14-runtime.md), T28 |
| Field lama masih muncul setelah mengubah default | [seed.ts L51–73](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/database/seed.ts#L51-L73) | [Migrasi metadata dan kompatibilitas](15-migration.md), T34 |

## Titik masuk yang sudah ada

| Lapisan | V1 | V2 dan batas perpindahan |
|---|---|---|
| Browser | [main.tsx L14–52](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/main.tsx#L14-L52) memuat halaman lazy dan QueryClient. [api.ts L13–38](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/api.ts#L13-L38) membungkus fetch dengan cookie dan prefix `/api` | Tambah `front/src/v2/routes.tsx` dan `command.ts`. Panggil `/v2/...` melalui wrapper. Resolve legacy ID sebelum redirect |
| Nest | [bootstrap-app.ts L17–26](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/bootstrap-app.ts#L17-L26) memasang prefix `api`. [app.module.ts L73–111](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/app.module.ts#L73-L111) memuat controller dan provider terpusat | Import `V2Module` di AppModule. `@Controller('v2/offers')` menghasilkan `/api/v2/offers`. Pertahankan guard, middleware dan filter |
| Shared | [permissions.ts L9–22](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/permissions.ts#L9-L22) menetapkan union object/action. [standard-fields.ts L74–99](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/standard-fields.ts#L74-L99) menentukan metadata | Tambah ekspor `shared/src/v2/index.ts` melalui barrel shared. Pisahkan ResourceKindV2 dari ObjectKey lama selama coexistence. Mapper eksplisit untuk policy |
| Storage | [data-source.ts L7–17](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/database/data-source.ts#L7-L17) menggunakan daftar ENTITIES, snake case dan glob migration. [entities/index.ts L1096–1110](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L1096-L1110) mengekspor daftar entity | Tambah V2_ENTITIES ke daftar yang digunakan CLI dan runtime, register repository per feature. Gunakan TypeORM MigrationInterface. Tetap matikan synchronize |
| Build | [vercel-build.sh L9–26](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/scripts/vercel-build.sh#L9-L26) memisah migration produksi dan seed preview | Pisahkan backfill dari build sebelum deploy schema. Jangan aktifkan dua writer pada ID yang sama |

## Struktur direktori usulan

```text
packages/
  shared/src/v2/
    resource.ts     commands.ts      money.ts       policy.ts     events.ts
  server/src/
    database/migrations/
    v2/
      v2.module.ts         entities.ts
      platform/            command-runner.ts   grants.ts           outbox.ts
      parties/             identity.ts         contact-query.ts    merge.ts
      intake/              receive.ts          process.ts          assign.ts
      acquisition/         valuation.ts        prepare-listing.ts  qualification.ts
      inventory/           ownership.ts        mandate.ts          listing.ts
      purchases/           profile.ts          assessment.ts       match.ts
      commercial/          viewing.ts          record-offer.ts     accept-offer.ts
      closing/             reserve.ts          cancel-sale.ts      complete-sale.ts
      finance/             fees.ts             ledger.ts           payout.ts
      operations/          work.ts             documents.ts        handover.ts
      channels/            sanity.ts           dispatch.ts         campaigns.ts
      reports/             owner-report.ts     dashboard.ts
  front/src/v2/
    routes.tsx       command.ts        query-keys.ts
    parties/         acquisition/      inventory/     purchases/
    commercial/      closing/          finance/       operations/
```

Nama seperti `commercial/accept-offer.ts` mengacu ke `packages/server/src/v2/` kecuali jika diawali front atau shared. Controller memvalidasi input dan mengambil actor dari session. Handler tidak menerima scope dari JSON. Jangan menyuntikkan service v1 yang membuat transaksi sendiri ke tengah unit kerja v2.

## Kontrak perintah bersama

**V1.** Mutation perubahan stage Deal dan transport yang digunakan saat ini.

[Detail.tsx L113–115](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/deals/Detail.tsx#L113-L115)

```tsx
const changeStage = useMutation({
  mutationFn: (stage: string) => api.patch<DealDetail>(`/deals/${id}`, { stage }),
  onSuccess: setSaved,
```

[api.ts L13–24](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/api.ts#L13-L24)

```ts

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: {
      'X-Requested-With': 'realvilla-crm',
      ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
```

**V2.** Wrapper lama mengembalikan body dan belum mengekspos ETag. Ekspor helper `request` dengan argumen keempat terbatas pada header concurrency. Pertahankan CSRF, FormData, credentials, ApiError dan session expiry.

```ts
// front/src/v2/command.ts
type Intent<T> = {
  path: string
  body: T
  key: string                // buat saat submit pertama, gunakan lagi untuk retry
  expectedVersion?: number
}
function send<T, U>(intent: Intent<T>): Promise<U> {
  return request<U>('POST', '/v2' + intent.path, intent.body, {
    'Idempotency-Key': intent.key,
    ...(intent.expectedVersion === undefined ? {} :
      { 'If-Match': '"' + intent.expectedVersion + '"' })
  })
}
```

Ambil version dari DTO yang sama dengan ETag. 412 memicu refetch dan diff tanpa menghapus draft. 409 menampilkan resolusi bisnis. Jangan membuat key baru saat timeout. Jika user mengubah body setelah preview, buat intent baru.

**V1.** Audit menulis lewat repository hasil injection. Memanggil metode ini di dalam closure transaksi saja belum membuatnya memakai EntityManager transaksi itu.

[audit.service.ts L33–40](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/audit/audit.service.ts#L33-L40)

```ts
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  async log(input: AuditInput): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await this.repo.insert(<any>{
      userId: input.userId,
      action: input.action,
```

**V2.** Satu tx mengalir hingga repository terakhir.

```ts
// platform/command-runner.ts — pseudocode
return db.transaction(async tx => {
  const actor = await access.requirePrincipal(tx, session)
  const receipt = await receipts.claim(tx, actor.id, action, key, fingerprint)
  if (receipt.replayed) return queries.authorizedResult(tx, actor, receipt.resultRef)
  const ctx = { tx, actor, correlationId, expectedVersion }
  const change = await handler.execute(ctx, input)
  await audit.append(tx, change.audit)
  await outbox.appendAll(tx, change.events)
  await receipts.finish(tx, receipt, change.resultRef)
  return queries.authorizedResult(tx, actor, change.resultRef)
})
```

- `claim` menggunakan unique (principal, action, key) dan insert-on-conflict. Fingerprint mencakup target, versi, payload dan digest file. Key sama dengan fingerprint berbeda ditolak. Replay memeriksa akses hasil sebelum precondition versi lama.
- `authorizedResult` mengembalikan ID dan proyeksi yang masih boleh dibaca. Jika aksi mengakhiri hak baca, kembalikan acknowledgement minimum. Jangan menyimpan DTO berisi PII sebagai cache lintas akses.
- `audit.append` memakai tx.getRepository(AuditLog), mendukung kind baru serta scrub field sensitif. Semua query dalam handler termasuk pemeriksaan policy menggunakan EntityManager yang sama.
- Transaksi gagal membatalkan receipt, audit sukses dan outbox. Penolakan akses dicatat terpisah sebagai upaya. Efek eksternal dimulai setelah commit.

Saat cutover, link lama ke Deal yang hanya memiliki penawaran mengarah ke Negotiation lewat alias. Jika mapping ambigu, tampilkan review berizin. Jangan mencoba UUID yang sama di beberapa tabel sampai salah satunya ditemukan. Tinjau penulis alternatif termasuk webhook, import, restore, bulk edit dan scheduler pada [bab 15](15-migration.md).

[Indeks](README.md) · [Lanjut ke alur seller](02-seller.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](10-code-map.md)

# 01 — Arsitektur, relasi dan kamus data

## Batas sistem

Pertahankan satu aplikasi modular dengan React/Vite, React Router dan TanStack Query di `packages/front`, NestJS/TypeORM di `packages/server`, kontrak dan fungsi murni di `packages/shared`, PostgreSQL di Neon. Web publik dan Sanity tetap terpisah. Perubahan modul dilakukan melalui layanan aplikasi yang memiliki data tersebut. Controller, worker, CLI impor dan webhook memanggil tindakan yang sama. UI tidak menghitung izin final atau mengatur transaksi lintas tabel.

| Modul pemilik | Menulis | Membaca atau menerbitkan |
|---|---|---|
| Identity dan Access | User, role, scope, team, share, cover | Keputusan akses untuk seluruh jalur |
| Relationships dan Inbox | Party, relationship, consent, enquiry | Identitas terbatas, assignment dan SLA |
| Acquisition | Seller opportunity, valuation, proposal | Data Property, pihak, histori dan hasil akuisisi |
| Inventory dan Mandates | Property, ownership, agreement, listing, publication intent | Kesiapan, periode, harga dan izin per kanal |
| Buyer dan Advice | Purchase, profile, assessment | Kriteria dan ringkasan finansial yang diizinkan |
| Commercial | Match, interest, recommendation, viewing, negotiation, offer | Permintaan koordinasi, hasil kunjungan dan offer diterima |
| Closing | Deal, team, checklist, reservation, deposit | Konfirmasi hasil transaksi per listing |
| Finance | Fee, alokasi, invoice, penerimaan, payout | Proyeksi pendapatan dan rekonsiliasi |
| Operations | Tugas, agenda, approval, document, audit, outbox | Aktivitas dan pekerjaan terjadwal |
| Channels dan Insights | Mapping provider, delivery, event analitik, read model | Sinkronisasi, laporan, metrik dan konflik |

Contoh batas transaksi. Layanan `AcceptOffer` meminta keputusan Commercial, Inventory, Closing dan Finance dalam satu unit kerja database. Masing-masing memakai transaksi yang sama. Setiap perubahan domain memeriksa invariant miliknya. HTTP ke Sanity, email dan render PDF menunggu commit. Proyeksi untuk daftar cepat boleh terlambat, otorisasi dan konfirmasi tindakan selalu membaca fakta terkini.

## Diagram inti

Nama disingkat. Tabel penghubung membuat kedua arah hubungan banyak-ke-banyak eksplisit. Garis menunjukkan keadaan setelah identifikasi, draft dapat menunggu resolusi.

```mermaid
erDiagram
    PARTY o|--o{ ENQUIRY : mengajukan
    PARTY ||--o{ OWNERSHIP : memiliki
    PROPERTY ||--o{ OWNERSHIP : riwayat
    PARTY ||--o{ SELLER_PARTY : berperan
    SELLER_OPPORTUNITY ||--o{ SELLER_PARTY : melibatkan
    PROPERTY o|--o{ SELLER_OPPORTUNITY : diprospek
    PROPERTY ||--o{ VALUATION : dinilai
    SELLER_OPPORTUNITY o|--o{ VALUATION : meminta
    SELLER_OPPORTUNITY ||--o{ PROPOSAL : mengajukan
    PROPERTY ||--o{ AGREEMENT : mandat
    AGREEMENT ||--|{ AGREEMENT_VERSION : versi
    AGREEMENT_VERSION ||--o{ AGREEMENT_PARTY : pihak
    PARTY ||--o{ AGREEMENT_PARTY : terikat
    PROPERTY ||--o{ LISTING : dipasarkan
    LISTING ||--o{ LISTING_MANDATE : riwayat
    AGREEMENT_VERSION ||--o{ LISTING_MANDATE : mengizinkan
    LISTING ||--o{ PUBLICATION : kanal
```

```mermaid
erDiagram
    PARTY ||--o{ PURCHASE_PARTICIPANT : berpartisipasi
    PURCHASE ||--|{ PURCHASE_PARTICIPANT : pembeli
    PURCHASE ||--o{ SEARCH_PROFILE : alternatif
    PURCHASE ||--o{ ASSESSMENT : dinilai
    SEARCH_PROFILE ||--o{ MATCH_RESULT : kecocokan
    LISTING ||--o{ MATCH_RESULT : kandidat
    PURCHASE ||--o{ INTEREST : tujuan
    LISTING ||--o{ INTEREST : ditinjau
    INTEREST ||--o{ VIEWING_PARTICIPATION : kunjungan
    VIEWING ||--|{ VIEWING_PARTICIPATION : peserta
    APPOINTMENT ||--o| VIEWING : jadwal
    INTEREST ||--o{ NEGOTIATION : sesi
    NEGOTIATION ||--|{ OFFER : putaran
    OFFER ||--o| DEAL : diterima
    PROPERTY ||--o{ LISTING : periode
    LISTING ||--o{ DEAL : transaksi
    PURCHASE ||--o{ DEAL : pembelian
    AGREEMENT_VERSION ||--o{ DEAL : syarat
    PARTY ||--o{ DEAL_PARTY : peran
    DEAL ||--|{ DEAL_PARTY : pihak
    DEAL ||--o{ RESERVATION : reservasi
    DEAL ||--o{ DEPOSIT : titipan
    DEAL ||--o{ COMMISSION : fee
    COMMISSION ||--o{ ALLOCATION : hak
    ALLOCATION ||--o{ PAYOUT_LINE : dibayar
    PAYOUT ||--|{ PAYOUT_LINE : rincian
    COMMISSION ||--o{ INVOICE_LINE : ditagih
    INVOICE ||--|{ INVOICE_LINE : rincian
    INVOICE ||--o{ PAYMENT_ALLOCATION : pelunasan
    PAYMENT ||--o{ PAYMENT_ALLOCATION : alokasi
```

## Konvensi fisik usulan

- Identitas internal UUID. Kode publik seperti `RV0016` adalah referensi unik yang tidak digunakan ulang. Gunakan tabel alias untuk deep link lama. Satu Property memiliki identitas stabil meski listing lama memiliki kode berbeda.
- Kolom bersama record mutable meliputi `id, created_at, created_by, updated_at, updated_by, version, archived_at?`. `?` berarti boleh kosong. Relasi memakai FK dan kebijakan hapus eksplisit. Simpan waktu sebagai instant UTC, zona IANA untuk jadwal dan tanggal lokal untuk kewajiban berbasis hari. Interval memakai `[from,to)`. Bila kontrak berlaku sampai akhir suatu hari, batas eksklusif adalah awal hari lokal berikutnya.
- Nilai uang dalam unit minor integer dengan Currency ISO, EUR dalam sen. Gunakan tipe cukup besar dan string integer desimal pada JSON. Persentase memakai basis point (10.000 = 100%) atau decimal eksplisit untuk tarif yang lebih presisi. Hindari float untuk nominal. Luas dalam m² dan koordinat numeric terpisah. `null` berarti tidak diketahui, berbeda dari 0 atau false.
- Enum machine key konsisten `snake_case`, label EN/ES di registry. Field kustom memakai ID stabil, tipe, validasi, sensitivitas, unit, mapping dan versi. Jangan memindahkan FK, nominal transaksi, state utama atau hak akses ke JSON bebas.
- Usulan `record_ref(id,kind)` terdaftar atomik untuk entity yang bisa diberi task, share, document, tag atau activity. FK ke record konkret untuk relasi inti. Untuk link lintas jenis, validasi pasangan jenis/ID dan siklus hidup target. Tidak ada akses yang diwarisi hanya karena link ada.
- Pisahkan tabel fakta, versi immutable dan proyeksi hasil hitung. Setiap snapshot menyimpan sumber, ID versi, waktu efektif, komponen yang digunakan dan alasan. Simpan data minimum, terutama untuk dokumen, kontrak dan keuangan.
- Satu agency adalah batas instalasi awal. Uji isolasi tim. Jika kelak mendukung beberapa agency dalam satu database, kunci, query, file, event dan indeks unik harus mencakup batas agency sebelum membuka akses kedua.

## Kamus relasi

Berikut atribut minimum selain kolom bersama. Jenis data dan indeks final harus diverifikasi di Fase 2. Nama singkat `purchase` berarti Purchase Opportunity, `assessment` berarti Financial Assessment.

### Identitas dan relasi

| Record | Atribut inti dan aturan |
|---|---|
| User, Role, Permission | user.status, role, locale, zone, availability, permission(action, object, scope, fieldGroup), flag. Akun login terpisah dari Party |
| Team, TeamMembership | team, user, roleInTeam, validFrom, validTo, manager. Keanggotaan dinilai pada waktu aksi |
| Responsibility, RecordShare, TemporaryCoverage | target, user, capacity, actions, fieldMask, validFrom, validTo, reason, grantedBy. Bedakan PIC, peserta dan pemberian akses |
| Party | kind person/organization, displayName, lifecycle, canonicalPartyId? untuk alias merge. Tepat satu subtype |
| Contact, Organization | partyId unik, nama terstruktur, bahasa, negara, foto atau logo, identitas terbatas, sumber awal, preferensi, manager relasi |
| ContactMethod, Address | partyId, kind, rawValue, normalizedValue, verifiedAt, primary, preference. Alamat pribadi opsional. Indeks lookup tidak memaksa telepon keluarga unik |
| ContactRelationship, OrganizationMembership | fromParty, toParty, role, period, evidence?, authorityScope? |
| Consent | party, purpose, channel, version, grant/withdraw, time, actor, source, evidence. Hitung izin terkini dari histori |
| Enquiry, Assignment, Response | externalSubmission?, party?, type, source, locale, channel, listing?, message, receivedAt, dueAt, state, resolution. Assignment menyimpan alasan dan periode. Response menyimpan arah, manusia/otomatis dan waktu |
| EnquiryLink, ExternalSubmission | tautan ke proses yang terpengaruh, source, externalId, digest, receivedAt, processingState, payloadRef terbatas |

### Seller dan inventaris

| Record | Atribut inti dan aturan |
|---|---|
| SellerOpportunity, SellerParty | propertyId? sampai qualified, purpose, source, portfolioGroup?, urgency, timeline, ownerExpectation, chargesAsOf, stage, outcome. Pihak memiliki role, primary dan dasar kewenangan |
| Valuation, Comparable, ValuationReport | property, requester, opportunity?, assessor, inspectionSnapshot, range, marketValue, recommendation, source, observedAt, adjustment, signedOffAt, reportVersion |
| Proposal | opportunity, valuation?, terms, askingPrice, validity, revision, sentAt, responseAt, outcome, documentVersion |
| Property | canonicalAddress, unit, coordinates, precision, identifiers, type, condition, measurements, custom fields. Tidak menyimpan status penjualan global |
| Ownership | propertyId, partyId, role, shareBps?, from, to?, verification, evidence. Catat perubahan dengan periode |
| AttributeDefinition, PropertyAttribute, PropertyMedia | stableKey, group, dataType, unit, websiteMapping?, source, value, observedAt, mediaRef, rights, visibility |
| Agreement | property, opportunity?, contractingAgent, type, priorAgreement?, state. Pihak diikat ke versi konkret |
| AgreementVersion, AgreementParty, Signature | effectiveRange, renewal, notice, feeTerms, strategy, minPrice?, channelGrants, party, signingRole, authorityEvidence, required, signedAt, immutableDocumentRef |
| Listing, ListingMandate | property, operation, reference, agent, askingPrice, currency, preparation, marketing, availability, mediaSet, contentVersions. Mandate mengikat listing dan agreementVersion selama periode aktif |
| ListingPriceHistory, StatusHistory | target, dimension, before, after, effectiveAt, source, reason, actor, correlationId |
| Publication | listing, channel, locale, desiredState, observedState, syncState, providerId, remoteRev, lastSyncedVersion, lastSuccessAt, errorCode |

### Buyer dan transaksi

| Record | Atribut inti dan aturan |
|---|---|
| Purchase, PurchaseParticipant | purpose, budget, targetDate, funding, qualification, searchState, outcome. Pihak memiliki role primary, co_buyer atau representative |
| SearchProfile, Criterion | purchase, status, operation, locations, hardRange, stretch, attributeKey, comparator, value, requirement, weight, criteriaVersion |
| FinancialProfile, Assessment, AdvisorAssignment | party, purchase, participatingParties, financialSourceRefs, advisor, authority, accessPeriod, decision, bankOptions, approvedBudget, expiry, summary |
| MatchResult | profile, listing, criteriaVersion, listingVersion, scoreVersion, eligibility, score, explanations, computedAt |
| Interest, Recommendation | purchase, listing, sentiment, reason, targetPrice?, lastActivityAt. Catat setiap pengiriman dengan channel, timestamp, revision, actor |
| ExternalProperty, Collection, CollectionItem | purchase, sourceURL, reference, source, priceObservedAt, revision, sentSnapshot. Item memilih satu dari listing atau externalProperty |
| Appointment, Participant, Tour | type, organizer, start, end, zone, allDay, state, context, attendees, resource, orderedStops. Waktu aktual terpisah dari jadwal |
| Viewing, ViewingParticipation, Feedback | appointment, listing, attendance, actualTime, interest, outcome, rating, privateNotes, buyerConfidential, teamSummary, ownerApprovedText, approvedBy |
| Negotiation, Offer, OfferResponse | interest, state, currentOfferId, round, previousOffer?, proposer, amount, conditions, expiry, evidence, response, respondedBy |
| Deal, DealParty, TransactionTeam | acceptedOffer, listing, property, purchase, agreementVersion, coordinator, parties, roles, agreedPrice, finalPrice?, stages, deadlines, completion evidence |
| Milestone, ChecklistItem, Reservation | deal, templateVersion, dependency, applicability, state, verifiedBy. Reservation mengunci property dan periode penjualan |
| Deposit, DepositMovement | deal, payer, custodian, expected, evidence, movementType, amount, verification, reconciliation, reversalOf? |

### Finance dan layanan bersama

| Record | Atribut inti dan aturan |
|---|---|
| Commission, TermsSnapshot, Template | deal, source, payer, calculationBase, termsVersion, taxMode, deductions, netBase, policyVersion, calculationVersion, approval |
| Allocation, Payout, PayoutLine | commission, role, beneficiary, percent/fixed, allocated, eligible, paid, approvedBy, paymentProof, reversalOf? |
| Invoice, InvoiceLine | party, number, issueDate, dueDate, currency, state, commissionId, amount, tax, adjustmentRef? |
| Payment, PaymentAllocation, FinancialAdjustment | payer, amount, currency, externalReference, verifiedAt, invoice, appliedAmount, reason, originalEntry, approver |
| Task, TaskDependency, Activity, Comment | context, owner, status, due, dependency, kind, audience, outcome, actor, bodyRef?, correlationId |
| Document, Version, Link, SignatureRequest | category, classification, storageKey, digest, approval, expiry, audience, target, recipient, providerEnvelope, signingOrder |
| ApprovalRequest, AuditLog | target, action, targetVersion, decision, approver, reason, timestamp, diff terbatas, actor, source |
| Notification, Outbox, InboxReceipt, AutomationExecution | recipient, template, eventId, aggregateVersion, ruleVersion, dedupeKey, schedule, lease, attempts, nextAttempt, result |
| MarketingTemplate, Asset, Campaign, ScheduledPublication | ownership, sourceVersion, locale, output, approval, dependencyHash, publicationIntent, providerReceipt |
| ExternalRecordMapping, SyncOperation, SyncConflict, WebsiteEvent | provider, environment, remoteId, locale, resource, revision, baseSnapshot, direction, fieldDiff, trackingCoverage, observedAt |

## Kunci dan konsistensi wajib

| Batas | Mekanisme target, termasuk saat dua request bersamaan |
|---|---|
| Transport | Unik (source, externalId) untuk submission dan (consumer, eventId) untuk penerimaan event. Bandingkan digest untuk payload berbeda |
| Pihak | Satu primary aktif per purchase. Referensi role hanya ke pihak terkait, tidak memilih owner pertama. Cegah siklus merge dan self-link |
| Ownership | Kunci Property sebelum mengubah periode. Uji semua titik perubahan interval untuk total share yang diketahui ≤ 10.000 bps. Tolak duplikasi periode pihak dan role yang sama |
| Agreement | Unik (agreement, revision). Versi efektif untuk tujuan yang sama tidak ambigu. Listing dan mandat harus menunjuk Property yang sama |
| Listing | Satu periode pemasaran jual utama yang aktif per aset sebagai default, banyak publication. Draft baru tidak menggeser listing lama |
| Matching | Satu interest per (purchase, listing), banyak match per profile dan versi. Satu sesi negosiasi terbuka per interest, satu offer terbuka per sesi |
| Transaksi | Unique acceptedOfferId, unique parsial propertyId untuk Deal jual utama aktif, reservation aktif eksklusif per aset. Cegah dua penjualan untuk siklus ownership yang sama |
| Keuangan | Referensi penerimaan unik per sumber, serialisasi alokasi dengan lock parent, total diterapkan tidak melampaui saldo. Nomor invoice tidak digunakan ulang |
| Proyeksi | Indeks (responsibleUserId,state,dueAt), (listingId,occurredAt), (partyId,period), (provider,environment,remoteId), (jobState,nextAttemptAt). Filter akses sebelum paging dan agregasi |

Nama constraint final mengikuti migration Fase 2. Validasi aplikasi memberi penjelasan yang bisa dipahami user. Constraint database dan transaksi melindungi dari perlombaan antarproses.

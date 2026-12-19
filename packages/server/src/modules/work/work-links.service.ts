import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { WorkLinkObject, canDo, displayName } from '@realvilla/shared';
import { DataSource, In } from 'typeorm';
import type { AuthState } from '../../common/request-context';
import { Buyer, Deal, Owner, Property } from '../../entities';
import { DealAccessService } from '../deals/deal-access.service';
import { ContactsService } from '../contacts/contacts.service';
import { PropertiesService } from '../properties/properties.service';

export interface LinkLabel {
  id: string;
  name: string;
  responsibleUserId?: string | null;
  /** Property reference, when it is a property. */
  reference?: string;
}

/** Checks and names the buyers, owners, properties and deals that tasks and appointments link to. */
@Injectable()
export class WorkLinksService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly contacts: ContactsService,
    private readonly properties: PropertiesService,
    private readonly deals: DealAccessService,
  ) {}

  /** The user must be able to open a record to link work to it. */
  async check(auth: AuthState, object: WorkLinkObject, id: string) {
    if (object === 'property') {
      const p = await this.db.getRepository(Property).findOne({ where: { id } });
      if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Property not found.' });
      if (!canDo(auth.access, 'property', 'view', await this.properties.ownership(p))) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot open this property.' });
      }
      return p;
    }
    if (object === 'deal') return (await this.deals.authorize(auth, id, 'view')).d;
    return (await this.contacts.authorize(object, auth, id, 'view')).r;
  }

  /** Names for many links at once: { buyer: Map, owner: Map, property: Map, deal: Map }. */
  async labels(ids: { buyer?: string[]; owner?: string[]; property?: string[]; deal?: string[] }) {
    const uniq = (a?: string[]) => [...new Set((a ?? []).filter(Boolean))];
    const [buyers, owners, props, deals] = await Promise.all([
      uniq(ids.buyer).length ? this.db.getRepository(Buyer).find({ where: { id: In(uniq(ids.buyer)) }, select: { id: true, firstName: true, lastName: true, responsibleUserId: true } }) : [],
      uniq(ids.owner).length ? this.db.getRepository(Owner).find({ where: { id: In(uniq(ids.owner)) }, select: { id: true, firstName: true, lastName: true, responsibleUserId: true } }) : [],
      uniq(ids.property).length
        ? this.db.getRepository(Property).find({ where: { id: In(uniq(ids.property)) }, select: { id: true, reference: true, titleEs: true, titleEn: true, streetAddress: true, municipality: true, responsibleUserId: true } })
        : [],
      uniq(ids.deal).length ? this.db.getRepository(Deal).find({ where: { id: In(uniq(ids.deal)) }, select: { id: true, title: true } }) : [],
    ]);
    return {
      buyer: new Map<string, LinkLabel>(buyers.map((b) => [b.id, { id: b.id, name: displayName(b), responsibleUserId: b.responsibleUserId }])),
      owner: new Map<string, LinkLabel>(owners.map((o) => [o.id, { id: o.id, name: displayName(o), responsibleUserId: o.responsibleUserId }])),
      property: new Map<string, LinkLabel & { address: string; municipality: string | null }>(
        props.map((p) => [p.id, { id: p.id, responsibleUserId: p.responsibleUserId, name: p.titleEs || p.titleEn || p.reference, reference: p.reference, address: p.streetAddress ?? '', municipality: p.municipality }]),
      ),
      deal: new Map<string, LinkLabel>(deals.map((d) => [d.id, { id: d.id, name: d.title }])),
    };
  }
}

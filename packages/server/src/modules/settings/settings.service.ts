import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AgencySettings, DEFAULT_AGENCY_SETTINGS, withAutomationDefaults, withCommissionDefaults, withMarketingDefaults } from '@realvilla/shared';
import { Repository } from 'typeorm';
import { AppSetting } from '../../entities';

const AGENCY_KEY = 'agency';

@Injectable()
export class SettingsService {
  private cache: { value: AgencySettings; at: number } | null = null;

  constructor(@InjectRepository(AppSetting) private readonly repo: Repository<AppSetting>) {}

  async getAgency(): Promise<AgencySettings> {
    if (this.cache && Date.now() - this.cache.at < 10_000) return this.cache.value;
    const row = await this.repo.findOne({ where: { key: AGENCY_KEY } });
    const saved = (row?.value as Partial<AgencySettings>) ?? {};
    const value = { ...DEFAULT_AGENCY_SETTINGS, ...saved, automations: withAutomationDefaults(saved.automations), commissions: withCommissionDefaults(saved.commissions), marketing: withMarketingDefaults(saved.marketing) };
    this.cache = { value, at: Date.now() };
    return value;
  }

  /** Forget the cached settings, so the next read comes from the database (tests rebuild it under a running app). */
  forget(): void {
    this.cache = null;
  }

  async setAgency(value: AgencySettings, userId: string | null): Promise<AgencySettings> {
    await this.repo.save({ key: AGENCY_KEY, value, updatedById: userId });
    this.cache = null;
    return this.getAgency();
  }
}

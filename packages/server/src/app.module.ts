import { FileStore } from './modules/files/file-store.service';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CsrfMiddleware } from './common/csrf.middleware';
import { ErrorFilter } from './common/error.filter';
import { dataSourceOptions } from './database/data-source';
import { ENTITIES } from './entities';
import { AuditController } from './modules/audit/audit.controller';
import { AuditService } from './modules/audit/audit.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthService } from './modules/auth/auth.service';
import { HealthController } from './modules/health/health.controller';
import { MailService } from './modules/mail/mail.service';
import { MetadataController } from './modules/metadata/metadata.controller';
import { MetadataService } from './modules/metadata/metadata.service';
import { RolesController } from './modules/roles/roles.controller';
import { RolesService } from './modules/roles/roles.service';
import { SettingsController } from './modules/settings/settings.controller';
import { SettingsService } from './modules/settings/settings.service';
import { UsersController } from './modules/users/users.controller';
import { UsersService } from './modules/users/users.service';
import { MediaController, MediaService } from './modules/media/media.controller';
import { PropertiesController } from './modules/properties/properties.controller';
import { PropertiesService } from './modules/properties/properties.service';
import { HttpSanityApi, SANITY_API } from './modules/website/sanity.client';
import { WebhooksController, WebsiteController } from './modules/website/website.controller';
import { WebsiteSyncService } from './modules/website/website-sync.service';
import { ContactsController, PropertyOwnersController } from './modules/contacts/contacts.controller';
import { ContactsService } from './modules/contacts/contacts.service';
import { LinksService } from './modules/contacts/links.service';
import { ImportsController } from './modules/imports/imports.controller';
import { ImportsService } from './modules/imports/imports.service';
import { LeadsController, LeadsWebhookController } from './modules/leads/leads.controller';
import { LeadsService } from './modules/leads/leads.service';
import { NotificationsController, NotificationsService } from './modules/notifications/notifications.service';
import { CommentsController, CommentsService } from './modules/comments/comments.service';
import { MatchingService } from './modules/matching/matching.service';
import { AutomationsService } from './modules/work/automations.service';
import { CalendarService } from './modules/work/calendar.service';
import { TasksService } from './modules/work/tasks.service';
import { WorkController } from './modules/work/work.controller';
import { WorkLinksService } from './modules/work/work-links.service';
import { DealAccessService } from './modules/deals/deal-access.service';
import { DealsController } from './modules/deals/deals.controller';
import { DealsService } from './modules/deals/deals.service';
import { DocumentsController } from './modules/documents/documents.controller';
import { DocumentsService } from './modules/documents/documents.service';
import { DashboardController } from './modules/reports/dashboard.controller';
import { DashboardService } from './modules/reports/dashboard.service';
import { OwnerReportController } from './modules/reports/owner-report.controller';
import { OwnerReportService } from './modules/reports/owner-report.service';
import { MarketingController } from './modules/marketing/marketing.controller';
import { MarketingService } from './modules/marketing/marketing.service';
import { DocumentTemplatesController, FeedsController, IntegrationsController } from './modules/integrations/integrations.controller';
import { DocumentTemplatesService } from './modules/integrations/document-templates.service';
import { FeedsService } from './modules/integrations/feeds.service';
import { IntegrationsService } from './modules/integrations/integrations.service';
import { CalendarSyncController } from './modules/calendar-sync/calendar-sync.controller';
import { CalendarSyncService } from './modules/calendar-sync/calendar-sync.service';
import { SocialController } from './modules/social/social.controller';
import { SocialService } from './modules/social/social.service';
import { EsignatureController } from './modules/esignature/esignature.controller';
import { EsignatureService } from './modules/esignature/esignature.service';
import { WhatsappController } from './modules/whatsapp/whatsapp.controller';
import { WhatsappService } from './modules/whatsapp/whatsapp.service';
import { JobsController } from './modules/jobs/jobs.controller';
import { JobsService } from './modules/jobs/jobs.service';

@Module({
  imports: [
    TypeOrmModule.forRoot(dataSourceOptions),
    TypeOrmModule.forFeature(ENTITIES),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }]),
    ScheduleModule.forRoot(),
  ],
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    RolesController,
    MetadataController,
    SettingsController,
    AuditController,
    PropertiesController,
    WebsiteController,
    WebhooksController,
    MediaController,
    ContactsController,
    PropertyOwnersController,
    LeadsWebhookController,
    LeadsController,
    ImportsController,
    NotificationsController,
    CommentsController,
    WorkController,
    DealsController,
    DocumentsController,
    OwnerReportController,
    DashboardController,
    IntegrationsController,
    FeedsController,
    DocumentTemplatesController,
    EsignatureController,
    CalendarSyncController,
    SocialController,
    WhatsappController,
    MarketingController,
    JobsController,
  ],
  providers: [
    FileStore,
    AuditService,
    SettingsService,
    MailService,
    AuthService,
    UsersService,
    RolesService,
    MetadataService,
    PropertiesService,
    WebsiteSyncService,
    JobsService,
    MediaService,
    NotificationsService,
    CommentsService,
    ContactsService,
    LinksService,
    LeadsService,
    WorkLinksService,
    MatchingService,
    CalendarService,
    TasksService,
    AutomationsService,
    ImportsService,
    DealAccessService,
    DealsService,
    DocumentsService,
    OwnerReportService,
    DashboardService,
    IntegrationsService,
    FeedsService,
    DocumentTemplatesService,
    EsignatureService,
    CalendarSyncService,
    SocialService,
    WhatsappService,
    MarketingService,
    { provide: SANITY_API, useClass: HttpSanityApi },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CsrfMiddleware).forRoutes('*');
  }
}

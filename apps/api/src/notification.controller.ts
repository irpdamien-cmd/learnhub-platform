import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { audit, type CurrentUser, Db, parse, text } from './common.js';
import { TEMPLATES } from './notifications.js';


@Controller('notifications')
export class NotificationController {
  constructor(private readonly db: Db) {}

  @Get()
  async list(@Me() me: CurrentUser) {
    const where = { userId: me.id, NOT: { template: { startsWith: 'account.' } } };
    const [items, unread] = await Promise.all([
      this.db.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, title: true, body: true, readAt: true, createdAt: true } }),
      this.db.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { items, unread };
  }

  @Post('read') @HttpCode(204)
  async read(@Me() me: CurrentUser) {
    await this.db.notification.updateMany({ where: { userId: me.id, readAt: null }, data: { readAt: new Date() } });
  }

  @Post('devices') @HttpCode(204)
  async device(@Me() me: CurrentUser, @Body() body: unknown) {
    const { token, platform } = parse(z.object({ token: text(200), platform: z.enum(['android', 'ios']) }), body);
    await this.db.pushDevice.upsert({ where: { token }, create: { token, platform, userId: me.id }, update: { userId: me.id, platform } });
  }

  @Delete('devices/:token') @HttpCode(204)
  async removeDevice(@Me() me: CurrentUser, @Param('token') token: string) {
    await this.db.pushDevice.deleteMany({ where: { token, userId: me.id } });
  }

  @Need('settings.manage') @Get('templates')
  async templates() {
    const custom = new Map((await this.db.notificationTemplate.findMany()).map((t) => [t.key, t]));
    return Object.entries(TEMPLATES).map(([key, t]) => ({ key, ...t, ...custom.get(key), changed: custom.has(key) }));
  }

  @Need('settings.manage') @Put('templates/:key')
  async saveTemplate(@Me() me: CurrentUser, @Param('key') key: string, @Body() body: unknown) {
    if (!TEMPLATES[key]) throw new NotFoundException();
    const data = parse(z.object({ subject: text(150), body: text(4000) }), body);
    return this.db.$transaction(async (tx) => {
      await audit(tx, me, 'template.saved', 'NotificationTemplate', key);
      return tx.notificationTemplate.upsert({ where: { key }, create: { key, ...data }, update: data });
    });
  }

  @Need('system.view') @Get('deliveries')
  deliveries() {
    return this.db.notificationDelivery.findMany({
      orderBy: { notification: { createdAt: 'desc' } }, take: 100,
      include: { notification: { select: { title: true, template: true, createdAt: true, user: { select: { email: true } } } } },
    });
  }
}

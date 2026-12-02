import { Body, Controller, Get, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { type PrismaClient, withTenant } from '@softema/db';
import { type MeDto, requiresTwoFactor, type WorkspaceDto, workspaceCreateSchema } from '@softema/shared';
import { ApiError } from '../common/errors';
import { CurrentUser, SessionGuard, type SessionUser } from '../common/guards';
import { parse } from '../common/validate';
import { APP_DB } from '../tokens';

/** Maps the status of hub.create_workspace (migration 0005) to the API answer. */
function created(r: { status: string; id?: string; name?: string }): { id: string; name: string } {
  if (r.status === 'ok' && r.id && r.name) return { id: r.id, name: r.name };
  if (r.status === 'forbidden') throw new ApiError(403, 'FORBIDDEN', 'Klientské prostory zakládají jen správci agentury.');
  if (r.status === 'duplicate') throw new ApiError(409, 'DUPLICATE_NAME', 'Prostor s tímto názvem už v agentuře existuje.', { name: 'Prostor s tímto názvem už v agentuře existuje.' });
  if (r.status === 'invalid_name') throw new ApiError(422, 'VALIDATION_FAILED', 'Název musí mít 2 až 80 znaků.', { name: 'Název musí mít 2 až 80 znaků.' });
  throw new Error(`hub.create_workspace: neočekávaný stav ${r.status}`);
}

@Controller('api/v1')
@UseGuards(SessionGuard)
export class WorkspacesController {
  constructor(@Inject(APP_DB) private readonly db: PrismaClient) {}

  @Get('me')
  me(@CurrentUser() user: SessionUser): Promise<MeDto> {
    return withTenant(this.db, { userId: user.id }, async tx => {
      const agencies = await tx.agency.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }); // RLS: only the user's own
      const admin = new Set(agencies.map(a => a.id));
      const memberships = await tx.workspaceMembership.findMany({ where: { userId: user.id }, select: { workspaceId: true, role: true } });
      const roles = new Map(memberships.map(m => [m.workspaceId, m.role]));
      const list = await tx.workspace.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, kind: true, agencyId: true } }); // RLS: only reachable ones
      const workspaces = list.map(w => ({ id: w.id, name: w.name, kind: w.kind, role: admin.has(w.agencyId) ? 'agency_admin' as const : roles.get(w.id)! }));
      return {
        user: { id: user.id, name: user.name, email: user.email, twoFactorEnabled: !!user.twoFactorEnabled, twoFactorRequired: agencies.length > 0 || workspaces.some(w => requiresTwoFactor(w.role)) },
        workspaces,
        agencies,
      };
    });
  }

  /**
   * A new client workspace of an agency. Only its administrators (checked again in the database), only with 2FA on,
   * like every administrator action (zadání 6.1). The creator reaches it through the agency; nobody else until invited.
   */
  @Post('workspaces') @HttpCode(201)
  create(@CurrentUser() user: SessionUser, @Body() body: unknown): Promise<WorkspaceDto> {
    const input = parse(workspaceCreateSchema, body);
    if (!user.twoFactorEnabled) throw new ApiError(403, 'TWO_FACTOR_REQUIRED', 'Správci musí mít zapnuté dvoufázové ověření. Nastavte si ho v Zabezpečení účtu.');
    return withTenant(this.db, { userId: user.id }, async tx => {
      const [{ r }] = await tx.$queryRaw<{ r: { status: string; id?: string; name?: string } }[]>`select hub.create_workspace(${input.agencyId}::uuid, ${input.name}) r`;
      const ws = created(r);
      // The audit row belongs to the new workspace: switch the context inside the same transaction.
      await tx.$queryRaw`select set_config('app.workspace_id', ${ws.id}, true)`;
      await tx.auditLog.create({ data: { workspaceId: ws.id, actorUserId: user.id, action: 'workspace.create', entity: 'workspace', entityId: ws.id, changedFields: ['name'] } });
      return { id: ws.id, name: ws.name, kind: 'client', role: 'agency_admin' };
    });
  }
}

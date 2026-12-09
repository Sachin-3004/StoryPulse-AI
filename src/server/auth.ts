import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, users, workspaceMembers, workspaces } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

export type WorkspaceRole = 'Owner' | 'Admin' | 'Analyst' | 'Writer' | 'Viewer';

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  Owner: 5,
  Admin: 4,
  Analyst: 3,
  Writer: 2,
  Viewer: 1,
};

// Ephemeral fallback secret per process when SESSION_SECRET env var is unset
const SIGNING_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

interface SessionPayload {
  userId: number;
  uid: string;
  email: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlSeconds = 60 * 60 * 12): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'SP-JWT' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');
  return `sp.${headerB64}.${bodyB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('sp.')) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [, headerB64, bodyB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function getOrCreateFirebaseUser(uid: string, email: string, name?: string, avatarUrl?: string) {
  try {
    const cleanEmail = email.toLowerCase().trim();
    const displayName = name?.trim() || cleanEmail.split('@')[0] || 'Studio User';

    const existingByEmail = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (existingByEmail.length > 0) {
      const updated = await db
        .update(users)
        .set({
          uid,
          name: existingByEmail[0].name || displayName,
          avatarUrl: avatarUrl || existingByEmail[0].avatarUrl,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      return updated[0];
    }

    const result = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        name: displayName,
        avatarUrl: avatarUrl || null,
        onboardingCompleted: false,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database error synchronizing user:', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

export interface AuthedRequest extends Request {
  authUser?: {
    id: number;
    uid: string;
    email: string;
    name: string;
    avatarUrl: string | null;
    onboardingCompleted: boolean;
  };
  workspace?: {
    id: number;
    name: string;
    isDemo: boolean;
    role: WorkspaceRole;
    retentionStrongThreshold: number;
    retentionWeakThreshold: number;
  };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication token is missing.' });
  }

  try {
    // 1. Check server-signed StoryPulse session token (email/password or demo session)
    const session = verifySessionToken(token);
    if (session) {
      const [dbUser] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
      if (!dbUser) {
        return res.status(401).json({ error: 'Session account no longer exists.' });
      }
      req.authUser = {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        name: dbUser.name,
        avatarUrl: dbUser.avatarUrl,
        onboardingCompleted: dbUser.onboardingCompleted,
      };
      return next();
    }

    // 2. Otherwise verify Firebase ID token
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      return res.status(401).json({ error: 'Google account must provide an email address.' });
    }
    const dbUser = await getOrCreateFirebaseUser(
      decoded.uid,
      decoded.email,
      decoded.name,
      decoded.picture
    );
    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      name: dbUser.name,
      avatarUrl: dbUser.avatarUrl,
      onboardingCompleted: dbUser.onboardingCompleted,
    };
    return next();
  } catch (err) {
    console.error('Auth verification failed:', err);
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireWorkspace(allowedRoles?: WorkspaceRole[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const headerWsId = req.headers['x-workspace-id'];
    const queryWsId = req.query.workspaceId;
    const rawId = Array.isArray(headerWsId)
      ? headerWsId[0]
      : headerWsId || (typeof queryWsId === 'string' ? queryWsId : undefined);

    try {
      let membership;
      if (rawId && /^\d+$/.test(String(rawId))) {
        const wsId = Number(rawId);
        const rows = await db
          .select({
            memberId: workspaceMembers.id,
            role: workspaceMembers.role,
            workspaceId: workspaces.id,
            workspaceName: workspaces.name,
            isDemo: workspaces.isDemo,
            retentionStrongThreshold: workspaces.retentionStrongThreshold,
            retentionWeakThreshold: workspaces.retentionWeakThreshold,
          })
          .from(workspaceMembers)
          .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
          .where(
            and(
              eq(workspaceMembers.userId, req.authUser.id),
              eq(workspaceMembers.workspaceId, wsId),
              eq(workspaceMembers.status, 'active')
            )
          )
          .limit(1);
        membership = rows[0];
      } else {
        const rows = await db
          .select({
            memberId: workspaceMembers.id,
            role: workspaceMembers.role,
            workspaceId: workspaces.id,
            workspaceName: workspaces.name,
            isDemo: workspaces.isDemo,
            retentionStrongThreshold: workspaces.retentionStrongThreshold,
            retentionWeakThreshold: workspaces.retentionWeakThreshold,
          })
          .from(workspaceMembers)
          .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
          .where(and(eq(workspaceMembers.userId, req.authUser.id), eq(workspaceMembers.status, 'active')))
          .limit(1);
        membership = rows[0];
      }

      if (!membership) {
        return res.status(403).json({
          error: 'Workspace access denied. You do not belong to the requested studio workspace.',
        });
      }

      const role = membership.role as WorkspaceRole;
      if (allowedRoles && !allowedRoles.includes(role)) {
        return res.status(403).json({
          error: `Insufficient permissions. Your workspace role (${role}) cannot perform this action.`,
        });
      }

      req.workspace = {
        id: membership.workspaceId,
        name: membership.workspaceName,
        isDemo: membership.isDemo,
        role,
        retentionStrongThreshold: membership.retentionStrongThreshold,
        retentionWeakThreshold: membership.retentionWeakThreshold,
      };
      return next();
    } catch (error) {
      console.error('Workspace authorization error:', error);
      return res.status(500).json({ error: 'Unable to verify workspace authorization.' });
    }
  };
}

export function hasRolePermission(role: WorkspaceRole, allowed: WorkspaceRole[]): boolean {
  return allowed.includes(role);
}

export function canManageRole(actorRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (actorRole === 'Owner') return true;
  if (actorRole === 'Admin') return ROLE_WEIGHT[actorRole] > ROLE_WEIGHT[targetRole];
  return false;
}

export async function recordAuditLog(params: {
  workspaceId?: number | null;
  userId?: number | null;
  action: string;
  resourceType: string;
  resourceId?: string | number | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      workspaceId: params.workspaceId ?? null,
      userId: params.userId ?? null,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId != null ? String(params.resourceId) : null,
      details: params.details ?? null,
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Audit log insert error:', err);
  }
}

// Lightweight sliding-window API rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      return res.status(429).json({
        error: 'Rate limit exceeded. Please wait a moment before retrying.',
      });
    }
    return next();
  };
}

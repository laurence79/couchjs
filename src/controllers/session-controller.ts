import express, { Request, Response, Application } from 'express';
import { AuthMiddleware } from '../auth-middleware.js';
import { SessionInfo, UserContext } from '../security.js';

export class SessionController {
  constructor(private authMiddleware: AuthMiddleware) {}

  apply(app: Application): void {
    app.post('/_session', express.json(), this.login.bind(this));
    app.get('/_session', this.getSession.bind(this));
    app.delete('/_session', this.logout.bind(this));
  }

  login(req: Request, res: Response): void {
    const { name, password } = req.body;

    if (!name || !password) {
      res.status(400).json({
        error: 'bad_request',
        reason: 'Missing name or password'
      });
      return;
    }

    const userCtx = this.authMiddleware.login(name, password);
    
    if (!userCtx) {
      res.status(401).json({
        error: 'unauthorized',
        reason: 'Name or password is incorrect.'
      });
      return;
    }

    // Create session
    const sessionManager = this.authMiddleware.getSessionManager();
    const sessionId = sessionManager.createSession(userCtx);

    // Set cookie
    res.setHeader('Set-Cookie', [
      `AuthSession=${sessionId}; Path=/; HttpOnly`,
    ]);

    const response: SessionInfo = {
      ok: true,
      userCtx,
      info: {
        authentication_handlers: ['cookie', 'default'],
        authentication_db: '_users',
        authenticated: 'cookie'
      }
    };

    res.json(response);
  }

  getSession(req: Request, res: Response): void {
    const userCtx: UserContext = req.userCtx || {
      name: null,
      roles: []
    };

    const response: SessionInfo = {
      ok: true,
      userCtx,
      info: {
        authentication_handlers: ['cookie', 'default'],
        authentication_db: '_users'
      }
    };

    res.json(response);
  }

  logout(req: Request, res: Response): void {
    const cookieHeader = req.headers.cookie;
    if (cookieHeader) {
      const match = cookieHeader.match(/AuthSession=([^;]+)/);
      if (match) {
        const sessionId = match[1];
        const sessionManager = this.authMiddleware.getSessionManager();
        sessionManager.deleteSession(sessionId);
      }
    }

    // Clear cookie
    res.setHeader('Set-Cookie', [
      'AuthSession=; Path=/; HttpOnly; Max-Age=0',
    ]);

    res.json({ ok: true });
  }
}


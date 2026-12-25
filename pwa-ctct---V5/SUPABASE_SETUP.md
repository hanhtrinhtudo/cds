# Supabase Database Setup

This MVP uses Supabase/PostgreSQL as the database only. It does not use Supabase Auth.

Authentication is managed by the app:

- Passwords are stored as bcrypt hashes in the `users` table.
- Login is checked by the backend.
- The backend issues a seven-day JWT containing `sub`, role, and account status.
- Protected APIs verify the backend-issued JWT.

## Environment

Create `.env` from `.env.example`:

```env
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-backend-only-service-role-key
JWT_SECRET=replace-with-a-random-secret-of-at-least-32-characters
VITE_API_BASE_URL=
```

Do not expose `SUPABASE_SERVICE_ROLE_KEY` or `JWT_SECRET` through `VITE_*`.
The server refuses to start when Supabase is missing or `JWT_SECRET` is shorter than 32 characters.

## Database

Run `schema.sql` in Supabase SQL Editor. It creates UUID-based `units`, the app-managed `users` table, and the rest of the application tables.

The schema is intended for a fresh MVP database. If an older database has text unit IDs or `users_profile` foreign keys, back it up and migrate those relationships before applying the UUID schema. Authentication always reads from `users`; it never reads from `users_profile` or `auth.users`.

Then run `seed.sql` for base organization/content data. It does not create user accounts.

Real accounts are created through registration and approved/assigned roles by an existing administrator.

## Tài khoản thật

Không tạo tài khoản mẫu. Người dùng đăng ký tài khoản thật; quản trị viên hiện hữu phê duyệt và gán vai trò. Tài khoản quản trị đầu tiên do đầu mối quản trị hệ thống xác thực cấp ở phía máy chủ.

## First Login With Temporary Password

Admins can create users through `POST /api/users` with `temporaryPassword`.

New admin-created users are stored with:

```text
must_change_password = true
```

Those users must call `POST /api/auth/change-password` before protected APIs allow normal work.
The existing login screen performs this change-password step automatically after a successful first login.

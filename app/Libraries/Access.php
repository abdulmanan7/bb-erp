<?php

namespace App\Libraries;

use App\Models\UserModel;

/**
 * Mobile roles and permissions. An admin grants these on the employee's login.
 * The CEO role and the admin account hold every permission, including the executive
 * summary and voucher management, which cannot be granted to anyone else.
 */
final class Access
{
    public const ROLE_EMPLOYEE = 'employee';
    public const ROLE_CEO = 'ceo';

    public const LEAVES_APPROVE = 'leaves.approve';
    public const ANNOUNCEMENTS_SEND = 'announcements.send';
    public const TEAM_VIEW = 'team.view';
    public const EXECUTIVE_VIEW = 'executive.view';
    public const VOUCHERS_MANAGE = 'vouchers.manage';

    /** Permissions an admin can grant individually. */
    public const ASSIGNABLE = [self::LEAVES_APPROVE, self::ANNOUNCEMENTS_SEND, self::TEAM_VIEW];

    public const CEO = [...self::ASSIGNABLE, self::EXECUTIVE_VIEW, self::VOUCHERS_MANAGE];

    public const ALL = self::CEO;

    public static function role(mixed $value): string
    {
        return $value === self::ROLE_CEO ? self::ROLE_CEO : self::ROLE_EMPLOYEE;
    }

    /** Keeps only known assignable permissions, in the format stored on the user row. */
    public static function toColumn(mixed $permissions): string
    {
        return implode(',', array_values(array_intersect(self::ASSIGNABLE, (array) $permissions)));
    }

    /** @return list<string> permissions granted individually, without those implied by the role */
    public static function granted(array $user): array
    {
        return array_values(array_intersect(self::ASSIGNABLE, explode(',', (string) ($user['permissions'] ?? ''))));
    }

    /** @return list<string> everything this user may do */
    public static function permissions(array $user): array
    {
        if (($user['type'] ?? '') === 'admin') {
            return self::ALL;
        }
        return self::role($user['mobile_role'] ?? null) === self::ROLE_CEO ? self::CEO : self::granted($user);
    }

    /** Checks the signed-in user against the database, so a changed role applies at once. */
    public static function allows(array $sessionUser, string $permission): bool
    {
        return in_array($permission, self::permissions((new UserModel())->find($sessionUser['uid'] ?? '') ?? []), true);
    }
}

<?php

namespace App\Libraries;

/**
 * Mobile roles and permissions. An admin grants these on the employee's login.
 * The CEO role holds every assignable permission plus the executive summary.
 * The admin account holds every permission, including voucher management, which nobody else can hold.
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

    public const CEO = [...self::ASSIGNABLE, self::EXECUTIVE_VIEW];

    public const ALL = [...self::CEO, self::VOUCHERS_MANAGE];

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
}

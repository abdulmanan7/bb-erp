<?php

namespace App\Libraries;

/**
 * Mobile roles and permissions. An admin grants these on the employee's login.
 * The CEO role holds every permission, including the executive summary that cannot be granted separately.
 */
final class Access
{
    public const ROLE_EMPLOYEE = 'employee';
    public const ROLE_CEO = 'ceo';

    public const LEAVES_APPROVE = 'leaves.approve';
    public const ANNOUNCEMENTS_SEND = 'announcements.send';
    public const EXECUTIVE_VIEW = 'executive.view';

    /** Permissions an admin can grant individually. */
    public const ASSIGNABLE = [self::LEAVES_APPROVE, self::ANNOUNCEMENTS_SEND];

    public const ALL = [...self::ASSIGNABLE, self::EXECUTIVE_VIEW];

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
        return self::role($user['mobile_role'] ?? null) === self::ROLE_CEO ? self::ALL : self::granted($user);
    }
}

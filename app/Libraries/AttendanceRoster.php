<?php

namespace App\Libraries;

use App\Models\AttendanceSessionModel;
use App\Models\EmployeeModel;
use Config\Attendance;
use DateTimeImmutable;
use DateTimeZone;

/** Every employee except the CEO, with their status for a day: checked in, checked out, on leave, or not checked in. */
final class AttendanceRoster
{
    public static function today(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone(config(Attendance::class)->defaultTimezone)))->format('Y-m-d');
    }

    /** @return array{date: string, counts: array<string, int>, employees: list<array>} */
    public static function forDate(string $date): array
    {
        AttendanceAutoClose::closeExpired();

        $sessions = new AttendanceSessionModel();
        $candidates = $sessions->listQuery(['from' => $date, 'to' => $date])->get()->getResultArray();
        if ($date === self::today()) {
            $candidates = [...$sessions->listQuery(['status' => 'active'])->get()->getResultArray(), ...$candidates];
        }
        $sessionByEmployee = [];
        foreach ($candidates as $row) {
            $sessionByEmployee[$row['employee_id']] ??= $row;
        }

        $leaves = db_connect()->table('leave_requests lr')
            ->select('lr.employee_id, lr.start_date, lr.end_date, lt.name AS leave_type_name')
            ->join('leave_types lt', 'lt.id = lr.leave_type_id', 'left')
            ->where('lr.status', 'approved')
            ->where('lr.start_date <=', $date)
            ->where('lr.end_date >=', $date)
            ->get()->getResultArray();
        $leaveByEmployee = array_column($leaves, null, 'employee_id');

        $rows = array_map(
            fn ($employee) => self::row($employee, $sessionByEmployee[$employee['id']] ?? null, $leaveByEmployee[$employee['id']] ?? null),
            (new EmployeeModel())->staff()->orderBy('name', 'ASC')->findAll()
        );
        $count = fn (string $status) => count(array_filter($rows, fn ($r) => $r['status'] === $status));

        return [
            'date'      => $date,
            'counts'    => [
                'checkedIn'    => $count('checked_in'),
                'checkedOut'   => $count('checked_out'),
                'notCheckedIn' => $count('not_checked_in'),
                'onLeave'      => $count('on_leave'),
            ],
            'employees' => $rows,
        ];
    }

    private static function row(array $employee, ?array $row, ?array $leave): array
    {
        $session = $row ? AttendanceSessionModel::present($row, true) : null;
        $status = match (true) {
            $session !== null && $session['status'] === 'active' => 'checked_in',
            $leave !== null => 'on_leave',
            $session !== null => 'checked_out',
            default => 'not_checked_in',
        };
        return [
            'id'          => $employee['id'],
            'name'        => $employee['name'],
            'designation' => $employee['designation'],
            'status'      => $status,
            'leave'       => $leave ? ['typeName' => $leave['leave_type_name'] ?? '', 'startDate' => $leave['start_date'], 'endDate' => $leave['end_date']] : null,
            'session'     => $session,
        ];
    }
}

<?php

namespace App\Controllers\Api\Mobile;

use App\Controllers\Api\BaseApiController;
use App\Libraries\AttendanceAutoClose;
use App\Libraries\AttendanceReport;
use App\Libraries\AttendanceRoster;
use App\Models\EmployeeModel;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Attendance;

/** Who is on site, away, on leave or not in yet, for one day, and one person's month. Leaves out coordinates. */
class Team extends BaseApiController
{
    public function index(): ResponseInterface
    {
        $roster = AttendanceRoster::forDate($this->date($this->request->getGet('date')) ?? AttendanceRoster::today());
        $employees = array_map(fn (array $row) => $this->row($row), $roster['employees']);
        $onSite = count(array_filter($employees, fn ($e) => $e['status'] === 'checked_in' && $e['session']['onSite'] === true));

        return $this->json([
            'date'      => $roster['date'],
            'counts'    => $roster['counts'] + ['onSite' => $onSite, 'total' => count($employees)],
            'employees' => $employees,
        ]);
    }

    /**
     * One person's month, newest day first. Unlike the web report, a day on approved leave counts as leave
     * rather than absence, and today counts as pending until they check in.
     */
    public function attendance(string $employeeId): ResponseInterface
    {
        AttendanceAutoClose::closeExpired();
        $employee = (new EmployeeModel())->staff()->where('id', $employeeId)->first();
        if (! $employee) {
            return $this->fail('Employee not found.', 404);
        }

        $today = AttendanceRoster::today();
        $month = (string) $this->request->getGet('month');
        if (! preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
            $month = substr($today, 0, 7);
        }
        ['from' => $from, 'to' => $to] = AttendanceReport::monthRange($month);
        $timezone = config(Attendance::class)->defaultTimezone;

        $sessions = AttendanceReport::sessions($from, $to, $employeeId);
        $projects = [];
        foreach (array_reverse($sessions) as $session) { // oldest first
            $projects[$session['attendanceDate']][$session['projectId']] = $session['projectName'];
        }
        $leaves = db_connect()->table('leave_requests lr')
            ->select('lr.start_date, lr.end_date, lt.name AS type_name')
            ->join('leave_types lt', 'lt.id = lr.leave_type_id', 'left')
            ->where('lr.employee_id', $employeeId)
            ->where('lr.status', 'approved')
            ->where('lr.start_date <=', $to)
            ->where('lr.end_date >=', $from)
            ->get()->getResultArray();

        $present = AttendanceReport::days($sessions);
        $days = array_map(function (array $day) use ($projects, $leaves, $today) {
            $leave = null;
            foreach ($leaves as $row) {
                if ($row['start_date'] <= $day['date'] && $row['end_date'] >= $day['date']) {
                    $leave = $row['type_name'] ?? '';
                    break;
                }
            }
            $day['status'] = match (true) {
                empty($day['absent']) => 'present',
                $leave !== null => 'on_leave',
                $day['date'] === $today => 'pending',
                default => 'absent',
            };
            unset($day['absent']);
            return $day + ['leaveType' => $leave, 'projects' => array_values($projects[$day['date']] ?? [])];
        }, AttendanceReport::withAbsences($present, $from, $to, $timezone));
        $count = fn (string $status) => count(array_filter($days, fn ($day) => $day['status'] === $status));

        return $this->json([
            'employee' => [
                'id'          => $employee['id'],
                'name'        => $employee['name'],
                'designation' => $employee['designation'] ?? '',
                'shiftHours'  => (float) $employee['shift_hours'],
            ],
            'month'    => $month,
            'timezone' => $timezone,
            'summary'  => AttendanceReport::summary($present, (float) $employee['shift_hours'])
                + ['daysAbsent' => $count('absent'), 'daysOnLeave' => $count('on_leave')],
            'days'     => array_reverse($days),
        ]);
    }

    private function row(array $row): array
    {
        $s = $row['session'];
        return [
            'id'          => $row['id'],
            'name'        => $row['name'],
            'designation' => $row['designation'] ?? '',
            'status'      => $row['status'],
            'leave'       => $row['leave'],
            'session'     => $s === null ? null : [
                'id'              => $s['id'],
                'projectName'     => $s['projectName'],
                'projectTimezone' => $s['projectTimezone'],
                'checkInAt'       => $s['checkIn']['at'] ?? null,
                'checkOutAt'      => $s['checkOut']['at'] ?? null,
                'durationSeconds' => $s['durationSeconds'],
                'lateMinutes'     => $s['lateMinutes'],
                'isLate'          => $s['isLate'],
                // Last known position inside the project boundary; null before the first location arrives.
                'onSite'          => $s['lastLocation']['inside'] ?? null,
                'lastSeenAt'      => $s['lastLocation']['at'] ?? null,
                'tracking'        => $s['lastLocation']['state'] ?? 'unavailable',
                'exceptions'      => $s['exceptions'],
            ],
        ];
    }
}

<?php

namespace App\Controllers\Api\Mobile;

use App\Controllers\Api\BaseApiController;
use App\Libraries\AttendanceRoster;
use CodeIgniter\HTTP\ResponseInterface;

/** Who is on site, away, on leave or not in yet, for one day. Leaves out coordinates. */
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

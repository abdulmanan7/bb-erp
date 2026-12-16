<?php

namespace App\Controllers\Api;

use App\Libraries\Notifier;
use App\Models\LeaveRequestModel;
use CodeIgniter\HTTP\ResponseInterface;

class Leaves extends BaseApiController
{
    private const REVIEW_STATUSES = ['approved', 'rejected'];

    public function index(): ResponseInterface
    {
        $filters = [
            'employeeId' => (string) $this->request->getGet('employeeId'),
            'status'     => (string) $this->request->getGet('status'),
        ];
        return $this->paginate((new LeaveRequestModel())->listQuery($filters), [LeaveRequestModel::class, 'map']);
    }

    public function show(string $id): ResponseInterface
    {
        $row = (new LeaveRequestModel())->detailed($id);
        return $row
            ? $this->json(['leave' => LeaveRequestModel::map($row)])
            : $this->fail('Leave request not found.', 404);
    }

    public function review(string $id): ResponseInterface
    {
        $m = new LeaveRequestModel();
        $leave = $m->find($id);
        if (! $leave) {
            return $this->fail('Leave request not found.', 404);
        }
        $b = $this->body();
        $status = (string) ($b['status'] ?? '');
        if (! in_array($status, self::REVIEW_STATUSES, true)) {
            return $this->fail('Status must be approved or rejected.');
        }
        if (($this->user()['id'] ?? '') === $leave['employee_id']) {
            return $this->fail('You cannot review your own leave request.', 403, 'SELF_REVIEW');
        }

        $now = $this->now();
        $remarks = mb_substr(trim((string) ($b['remarks'] ?? '')), 0, 255);
        // Conditional on the status so two reviewers cannot both decide the same request.
        $m->where(['id' => $id, 'status' => 'pending'])->set([
            'status'        => $status,
            'admin_remarks' => $remarks,
            'reviewed_by'   => $this->user()['name'],
            'reviewed_at'   => $now,
            'updated_at'    => $now,
        ])->update();
        if (db_connect()->affectedRows() === 0) {
            return $this->fail('Only pending leave requests can be reviewed.', 409, 'LEAVE_NOT_PENDING');
        }

        $row = $m->detailed($id);
        (new Notifier())->notify(
            [$leave['employee_id']],
            'leave',
            "Leave request {$status}",
            "Your {$row['leave_type_name']} from {$row['start_date']} to {$row['end_date']} was {$status}."
                . ($remarks !== '' ? " Remarks: {$remarks}" : ''),
            'leave',
            $id,
            "leave:{$id}:{$status}"
        );
        return $this->json(['leave' => LeaveRequestModel::map($row)]);
    }
}

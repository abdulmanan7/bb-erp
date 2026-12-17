<?php

namespace App\Models;

use App\Libraries\Access;
use CodeIgniter\Model;

class EmployeeModel extends Model
{
    protected $table = 'employees';
    protected $primaryKey = 'id';
    protected $returnType = 'array';
    protected $useTimestamps = false;
    protected $allowedFields = [
        'id', 'name', 'phone', 'designation',
        'basic_salary', 'allowance', 'deduction', 'bonus', 'shift_hours', 'created_at',
    ];

    /** Employees who record attendance and receive salary slips. The CEO does neither. */
    public function staff(): static
    {
        return $this->where(
            'NOT EXISTS (SELECT 1 FROM users u WHERE u.employee_id = employees.id AND u.mobile_role = ' . $this->db->escape(Access::ROLE_CEO) . ')',
            null,
            false
        );
    }

    public function assignedHeadIds(string $employeeId): array
    {
        return array_column(
            $this->db->table('employee_heads')->select('head_id')->where('employee_id', $employeeId)->get()->getResultArray(),
            'head_id'
        );
    }

    public function setAssignedHeads(string $employeeId, array $headIds): void
    {
        $pivot = $this->db->table('employee_heads');
        $pivot->where('employee_id', $employeeId)->delete();
        $rows = [];
        foreach (array_unique(array_filter($headIds)) as $headId) {
            $rows[] = ['employee_id' => $employeeId, 'head_id' => (string) $headId];
        }
        if ($rows !== []) {
            $pivot->insertBatch($rows);
        }
    }

    public function map(array $r): array
    {
        $user = (new UserModel())->findByEmployee($r['id']);
        return [
            'id'           => $r['id'],
            'name'         => $r['name'],
            'phone'        => $r['phone'] ?? '',
            'designation'  => $r['designation'] ?? '',
            'basic'        => (float) ($r['basic_salary'] ?? 0),
            'allowance'    => (float) ($r['allowance'] ?? 0),
            'deduction'    => (float) ($r['deduction'] ?? 0),
            'bonus'        => (float) ($r['bonus'] ?? 0),
            'shiftHours'   => (float) ($r['shift_hours'] ?? 8),
            'loginEnabled' => $user !== null,
            'username'     => $user['username'] ?? '',
            'mobileRole'   => Access::role($user['mobile_role'] ?? null),
            'permissions'  => Access::granted($user ?? []),
            'assignedHeads' => $this->assignedHeadIds($r['id']),
            'createdAt'    => $r['created_at'] ?? null,
        ];
    }

    public function allMapped(): array
    {
        return array_map(fn ($r) => $this->map($r), $this->orderBy('name', 'ASC')->findAll());
    }
}

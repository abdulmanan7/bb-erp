<?php

namespace App\Filters;

use App\Libraries\Access;
use App\Libraries\ApiUser;
use App\Models\MobileSessionModel;
use App\Models\UserModel;
use CodeIgniter\Filters\FilterInterface;
use CodeIgniter\HTTP\RequestInterface;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * Usage: ['filter' => 'auth']           — any logged-in user (cookie session or mobile bearer token)
 *        ['filter' => 'auth:admin']     — admin only
 *        ['filter' => 'auth:employee']  — employee accounts only (mobile app)
 *        ['filter' => 'auth:mobile,leaves.approve'] — an employee or the admin, holding that permission (see Access)
 *
 * An admin signed in on the mobile app may only use /api/mobile routes, so a lost phone
 * cannot reach backup, restore or reset.
 */
class AuthFilter implements FilterInterface
{
    public function before(RequestInterface $request, $arguments = null)
    {
        $bearer = str_starts_with($request->getHeaderLine('Authorization'), 'Bearer ');
        $user = $this->resolveUser($request);
        if (! $user) {
            return service('response')->setStatusCode(401)->setJSON(['error' => 'Not logged in']);
        }
        if ($bearer && $user['role'] === 'admin' && ! str_contains('/' . trim($request->getUri()->getPath(), '/') . '/', '/api/mobile/')) {
            return service('response')->setStatusCode(403)->setJSON(['error' => 'Use the web app for this.', 'code' => 'WEB_ONLY']);
        }
        if ($arguments !== null && in_array('mobile', $arguments, true) && ! in_array($user['role'], ['employee', 'admin'], true)) {
            return service('response')->setStatusCode(403)->setJSON(['error' => 'Not allowed']);
        }
        if ($arguments !== null && in_array('admin', $arguments, true) && $user['role'] !== 'admin') {
            return service('response')->setStatusCode(403)->setJSON(['error' => 'Admin access required']);
        }
        if ($arguments !== null && in_array('employee', $arguments, true) && $user['role'] !== 'employee') {
            return service('response')->setStatusCode(403)->setJSON(['error' => 'Employee access required']);
        }
        // Read from the database, not the session, so a revoked permission stops working at once.
        $required = array_intersect(Access::ALL, $arguments ?? []);
        if ($required !== [] && array_diff($required, Access::permissions((new UserModel())->find($user['uid']) ?? [])) !== []) {
            return service('response')->setStatusCode(403)->setJSON(['error' => 'You do not have permission to do this.', 'code' => 'PERMISSION_DENIED']);
        }
    }

    public function after(RequestInterface $request, ResponseInterface $response, $arguments = null)
    {
        // no-op
    }

    private function resolveUser(RequestInterface $request): ?array
    {
        $header = $request->getHeaderLine('Authorization');
        if (! str_starts_with($header, 'Bearer ')) {
            return session()->get('erp_user');
        }

        $user = (new MobileSessionModel())->userForAccessToken(substr($header, 7));
        if ($user) {
            ApiUser::set($user);
        }
        return $user;
    }
}

import PasswordDialog from './PasswordDialog';
import { NavLink, useNavigate } from 'react-router-dom';
import { canVisit, endSession, getRole } from '../utils/api';
import Brand from './Brand';

const links = [
  ['/dashboard', 'Dashboard'],
  ['/pos', 'POS'],
  ['/inventory', 'Inventory'],
  ['/branches', 'Branches'],
  ['/employees', 'Employees'],
  ['/reports', 'Reports'],
];

export default function Sidebar() {
  const navigate = useNavigate();
  async function logout() {
    try {
      await endSession();
    } finally {
      navigate('/', { replace: true });
    }
  }
  return (
    <header className="masthead">
      <div className="masthead-inner">
        <Brand />
        <nav aria-label="Main navigation">
          {links
            .filter(([to]) => canVisit(to))
            .map(([to, label]) => (
              <NavLink key={to} to={to}>
                {label}
              </NavLink>
            ))}
        </nav>
        <div className="account">
          <span>{getRole()}</span>
          <PasswordDialog />
          <button onClick={logout}>Logout</button>
        </div>
      </div>
    </header>
  );
}

import { useRef } from 'react';
import '../pages/work.css';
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
  const drawer = useRef(null);
  const groups = {
    Operations: [...links, ['/work/orders', 'Orders & returns'], ['/work/shifts', 'Shifts & cash']],
    Marketing: [
      ['/work/customers', 'Customers'],
      ['/work/promotions', 'Promotions'],
    ],
    Supply: [
      ['/work/purchasing', 'Purchasing'],
      ['/work/warehouse', 'Warehouse'],
    ],
    Management: [
      ['/work/catalog', 'Product catalog'],
      ['/work/accounts', 'Accounts'],
    ],
    Personal: [
      ['/work/profile', 'My profile'],
      ['/work/notifications', 'Notifications'],
      ['/work/activity', 'Activity log'],
    ],
  };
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
        <button className="nav-open" onClick={() => drawer.current.showModal()}>
          Menu
        </button>
        <dialog className="drawer" ref={drawer}>
          <div className="between">
            <Brand />
            <button onClick={() => drawer.current.close()}>Close</button>
          </div>
          {Object.entries(groups).map(([heading, entries]) => {
            const visible = entries.filter(([to]) => canVisit(to));
            return (
              visible.length > 0 && (
                <section key={heading}>
                  <h3>{heading}</h3>
                  {visible.map(([to, label]) => (
                    <NavLink key={to} to={to} onClick={() => drawer.current.close()}>
                      {label}
                    </NavLink>
                  ))}
                </section>
              )
            );
          })}
          <div className="mt-3">
            <PasswordDialog />
          </div>
        </dialog>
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

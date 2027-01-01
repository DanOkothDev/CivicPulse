import uuid

from app.extensions import db
from app.models import Area, Category, Department, User


def test_admin_can_create_categories(client, app, token_for):
    headers = {'Authorization': 'Bearer ' + token_for('admin')}
    name = f'Test category {uuid.uuid4().hex}'
    forbidden_headers = {'Authorization': 'Bearer ' + token_for('resident')}

    assert client.post('/api/v1/categories', json={'name': name}).status_code == 401
    assert client.post('/api/v1/categories', json={'name': name},
                       headers=forbidden_headers).status_code == 403

    created = client.post('/api/v1/categories', json={'name': name, 'icon': 'test-icon'},
                          headers=headers)
    assert created.status_code == 201
    assert created.json['name'] == name
    assert created.json['icon'] == 'test-icon'
    assert any(category['id'] == created.json['id']
               for category in client.get('/api/v1/categories').json)

    duplicate = client.post('/api/v1/categories', json={'name': name}, headers=headers)
    invalid = client.post('/api/v1/categories', json={'name': ' '}, headers=headers)
    assert duplicate.status_code == 409
    assert invalid.status_code == 422

    with app.app_context():
        db.session.delete(db.session.get(Category, created.json['id']))
        db.session.commit()


def test_admin_can_create_areas(client, app, token_for):
    headers = {'Authorization': 'Bearer ' + token_for('admin')}
    name = f'Test area {uuid.uuid4().hex}'
    forbidden_headers = {'Authorization': 'Bearer ' + token_for('resident')}

    assert client.post('/api/v1/areas', json={'name': name}).status_code == 401
    assert client.post('/api/v1/areas', json={'name': name},
                       headers=forbidden_headers).status_code == 403

    created = client.post('/api/v1/areas', json={'name': name}, headers=headers)
    assert created.status_code == 201
    assert created.json['name'] == name
    assert any(area['id'] == created.json['id'] for area in client.get('/api/v1/areas').json)

    duplicate = client.post('/api/v1/areas', json={'name': name}, headers=headers)
    invalid = client.post('/api/v1/areas', json={'name': ' '}, headers=headers)
    assert duplicate.status_code == 409
    assert invalid.status_code == 422

    with app.app_context():
        db.session.delete(db.session.get(Area, created.json['id']))
        db.session.commit()


def test_admin_can_set_and_clear_area_boundary(client, app, token_for):
    headers = {'Authorization': 'Bearer ' + token_for('admin')}
    area = client.post('/api/v1/areas', json={'name': f'Boundary test {uuid.uuid4().hex}'},
                       headers=headers)
    assert area.status_code == 201
    area_id = area.json['id']
    boundary = {
        'type': 'Polygon',
        'coordinates': [[[36.8, -1.3], [36.9, -1.3], [36.9, -1.2],
                         [36.8, -1.2], [36.8, -1.3]]],
    }
    updated = client.patch(f'/api/v1/areas/{area_id}', json={'boundary': boundary}, headers=headers)
    assert updated.status_code == 200
    assert updated.json['boundary'] == boundary
    assert any(row['id'] == area_id and row['boundary'] == boundary
               for row in client.get('/api/v1/areas').json)

    cleared = client.patch(f'/api/v1/areas/{area_id}', json={'boundary': None}, headers=headers)
    assert cleared.status_code == 200 and cleared.json['boundary'] is None
    assert client.patch(f'/api/v1/areas/{area_id}', json={'boundary': {'type': 'LineString'}},
                        headers=headers).status_code == 422
    assert client.patch(f'/api/v1/areas/{area_id}', json={
        'boundary': {'type': 'Polygon', 'coordinates': [[[181, 0], [0, 1], [1, 0], [181, 0]]]},
    }, headers=headers).status_code == 422

    with app.app_context():
        db.session.delete(db.session.get(Area, area_id))
        db.session.commit()


def test_areas_include_county_id_and_handle_null_county(client, app, token_for):
    headers = {'Authorization': 'Bearer ' + token_for('admin')}
    county = client.get('/api/v1/counties').json[0]
    assigned_name = f'County ward {uuid.uuid4().hex}'
    unassigned_name = f'Unassigned ward {uuid.uuid4().hex}'

    assigned = client.post(
        '/api/v1/areas',
        json={'name': assigned_name, 'county_id': county['id']},
        headers=headers,
    )
    unassigned = client.post(
        '/api/v1/areas',
        json={'name': unassigned_name},
        headers=headers,
    )
    assert assigned.status_code == 201
    assert unassigned.status_code == 201
    assert assigned.json['county_id'] == county['id']
    assert unassigned.json['county_id'] is None

    rows = {row['id']: row for row in client.get('/api/v1/areas').json}
    assert rows[assigned.json['id']] == {
        'id': assigned.json['id'],
        'name': assigned_name,
        'county_id': county['id'],
        'boundary': None,
    }
    assert rows[unassigned.json['id']] == {
        'id': unassigned.json['id'],
        'name': unassigned_name,
        'county_id': None,
        'boundary': None,
    }

    with app.app_context():
        db.session.delete(db.session.get(Area, assigned.json['id']))
        db.session.delete(db.session.get(Area, unassigned.json['id']))
        db.session.commit()


def test_admin_cannot_create_official_accounts_through_role_updates(client, app, token_for, make_user):
    email, _ = make_user('resident')
    with app.app_context():
        user = User.query.filter_by(email=email).one()
        user_id, county_id = user.id, user.county_id
        department_id = Department.query.filter_by(county_id=county_id).order_by(Department.id).first().id

    headers = {'Authorization': 'Bearer ' + token_for('admin')}
    resident_headers = {'Authorization': 'Bearer ' + token_for('resident')}
    path = f'/api/v1/users/{user_id}/role'

    assert client.patch(path, json={'role': 'verifier'}).status_code == 401
    assert client.patch(path, json={'role': 'verifier'},
                        headers=resident_headers).status_code == 403

    updated = client.patch(path, json={
        'role': 'authority', 'county_id': county_id, 'department_id': department_id,
    }, headers=headers)
    assert updated.status_code == 403
    with app.app_context():
        assert User.query.get(user_id).role == 'resident'

    invalid = client.patch(path, json={'role': 'owner'}, headers=headers)
    missing = client.patch('/api/v1/users/99999999/role', json={'role': 'resident'}, headers=headers)
    assert invalid.status_code == 422
    assert missing.status_code == 404

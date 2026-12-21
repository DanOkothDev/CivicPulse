import io
from types import SimpleNamespace

import pytest
from azure.core.exceptions import ResourceNotFoundError
from werkzeug.datastructures import FileStorage

from app import storage


JPEG = b'\xff\xd8\xff' + b'fake-jpeg-data'


def make_photo():
    return FileStorage(
        stream=io.BytesIO(JPEG),
        filename='test.jpg',
        content_type='image/jpeg',
    )


def test_local_photo_lifecycle(app):
    with app.app_context():
        photo = make_photo()
        ext = storage.photo_extension(photo)

        assert ext == 'jpg'

        rel = storage.save_photo(photo, ext)

        assert rel.startswith('reports/')
        assert rel.endswith('.jpg')

        content, content_type = storage.read_photo(rel)

        assert content == JPEG
        assert content_type == 'image/jpeg'

        destination = app.config['UPLOAD_FOLDER'] + '/downloaded.jpg'
        storage.download_photo(rel, destination)

        with open(destination, 'rb') as downloaded:
            assert downloaded.read() == JPEG

        storage.delete_photo(rel)

        with pytest.raises(FileNotFoundError):
            storage.read_photo(rel)


def test_local_capture_photo_lifecycle(app):
    with app.app_context():
        photo = make_photo()
        ext = storage.photo_extension(photo)

        rel = storage.save_photo(photo, ext, namespace='captures')

        assert rel.startswith('captures/')
        assert rel.endswith('.jpg')

        content, content_type = storage.read_photo(rel)
        assert content == JPEG
        assert content_type == 'image/jpeg'

        destination = app.config['UPLOAD_FOLDER'] + '/downloaded-capture.jpg'
        storage.download_photo(rel, destination)
        with open(destination, 'rb') as downloaded:
            assert downloaded.read() == JPEG

        storage.delete_photo(rel)
        with pytest.raises(FileNotFoundError):
            storage.read_photo(rel)


@pytest.mark.parametrize(
    'path',
    [
        '../secret.txt',
        'reports/../../secret.txt',
        'captures/../../secret.txt',
        'C:\\Windows\\secret.txt',
        '/etc/passwd',
        'reports/',
        'captures/',
        'other/photo.jpg',
        'captures/nested/photo.jpg',
        'reports/photo name.jpg',
        'reports/photo:name.jpg',
        'reports/photo\tname.jpg',
        'reports/bad\x00.jpg',
    ],
)
def test_invalid_photo_paths_are_rejected(app, path):
    with app.app_context():
        with pytest.raises(ValueError):
            storage.read_photo(path)
        with pytest.raises(ValueError):
            storage.download_photo(path, app.config['UPLOAD_FOLDER'] + '/invalid-download.jpg')
        with pytest.raises(ValueError):
            storage.delete_photo(path)


def test_azure_photo_lifecycle(app, tmp_path, monkeypatch):
    blobs = {}

    class FakeBlob:
        def __init__(self, name):
            self.name = name

        def upload_blob(self, stream, overwrite, content_settings):
            blobs[self.name] = {
                'content': stream.read(),
                'content_type': content_settings.content_type,
            }

        def get_blob_properties(self):
            if self.name not in blobs:
                from azure.core.exceptions import ResourceNotFoundError
                raise ResourceNotFoundError('Blob not found')

            return SimpleNamespace(
                content_settings=SimpleNamespace(
                    content_type=blobs[self.name]['content_type']
                )
            )

        def download_blob(self):
            if self.name not in blobs:
                from azure.core.exceptions import ResourceNotFoundError
                raise ResourceNotFoundError('Blob not found')

            content = blobs[self.name]['content']

            return SimpleNamespace(readall=lambda: content)

        def delete_blob(self):
            if self.name not in blobs:
                from azure.core.exceptions import ResourceNotFoundError
                raise ResourceNotFoundError('Blob not found')

            del blobs[self.name]

    class FakeBlobService:
        def get_blob_client(self, container, blob):
            assert container == 'civicpulse-photos'
            return FakeBlob(blob)

    monkeypatch.setattr(
        storage,
        'DefaultAzureCredential',
        lambda: object(),
    )
    monkeypatch.setattr(
        storage,
        'BlobServiceClient',
        lambda account_url, credential: FakeBlobService(),
    )

    with app.app_context():
        app.config.update({
            'STORAGE_BACKEND': 'azure',
            'AZURE_STORAGE_ACCOUNT_URL': 'https://example.blob.core.windows.net',
            'AZURE_STORAGE_CONTAINER': 'civicpulse-photos',
        })

        app.extensions.pop('civicpulse_blob_service', None)

        photo = make_photo()
        rel = storage.save_photo(photo, 'jpg')

        assert blobs[rel]['content'] == JPEG
        assert blobs[rel]['content_type'] == 'image/jpeg'

        content, content_type = storage.read_photo(rel)

        assert content == JPEG
        assert content_type == 'image/jpeg'

        destination = tmp_path / 'azure-download.jpg'
        storage.download_photo(rel, str(destination))

        assert destination.read_bytes() == JPEG

        storage.delete_photo(rel)

        assert rel not in blobs

        photo = make_photo()
        capture_rel = storage.save_photo(photo, 'jpg', namespace='captures')

        assert capture_rel.startswith('captures/')
        assert blobs[capture_rel]['content'] == JPEG
        assert blobs[capture_rel]['content_type'] == 'image/jpeg'

        content, content_type = storage.read_photo(capture_rel)
        assert content == JPEG
        assert content_type == 'image/jpeg'

        capture_destination = tmp_path / 'azure-capture-download.jpg'
        storage.download_photo(capture_rel, str(capture_destination))
        assert capture_destination.read_bytes() == JPEG

        storage.delete_photo(capture_rel)
        assert capture_rel not in blobs


def test_azure_read_missing_blob_propagates(app, monkeypatch):
    class MissingBlob:
        def get_blob_properties(self):
            raise ResourceNotFoundError('Blob not found')

    class MissingBlobService:
        def get_blob_client(self, container, blob):
            assert container == 'civicpulse-photos'
            assert blob == 'reports/missing.jpg'
            return MissingBlob()

    monkeypatch.setattr(storage, 'DefaultAzureCredential', lambda: object())
    monkeypatch.setattr(
        storage,
        'BlobServiceClient',
        lambda account_url, credential: MissingBlobService(),
    )

    with app.app_context():
        app.config.update({
            'STORAGE_BACKEND': 'azure',
            'AZURE_STORAGE_ACCOUNT_URL': 'https://example.blob.core.windows.net',
            'AZURE_STORAGE_CONTAINER': 'civicpulse-photos',
        })
        app.extensions.pop('civicpulse_blob_service', None)

        with pytest.raises(ResourceNotFoundError):
            storage.read_photo('reports/missing.jpg')